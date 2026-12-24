"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {parsePlan,recognizesRich,fallbackText,createRichResponse}=require("../src/utils/aiRichResponse");
const {createRichMenu,parseAction}=require("../src/utils/aiRichMenu");
const {menuContent,verifyMenuWire}=require("../src/utils/aiDraftMenu");
const {proto}=require("@whiskeysockets/baileys");
const question="Me dê opções de estudo para aprender JavaScript";
const option=label=>({label,description:"Método de estudo",answer:"Pratique "+label+" com exemplos simples."});
const quick={format:"quick",text:"Escolha um método.",options:[option("Exercícios"),option("Projetos")]};
const list={format:"list",text:"Escolha uma opção.",options:["Leitura","Vídeos","Exercícios","Projetos"].map(option)};
const carousel={format:"carousel",text:"Compare os recursos.",assets:["voice","pdf"]};
const textPlan={format:"text",text:"Comece por variáveis e funções."};
function ctx(chat="123-456@g.us",sender="333@s.whatsapp.net",sessionId="a",text=question){
    const sent=[];
    return {chat,sender,sessionId,isOwner:true,isGroup:true,naturalOwnerVerified:true,text,message:{key:{id:"fixture",fromMe:false,remoteJid:chat,participant:sender},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...args)=>sent.push(args)},sent};
}
test("strict structured plans accept all four formats",()=>{
    for(const plan of [quick,list,carousel,textPlan])assert.deepEqual(parsePlan(JSON.stringify(plan)),plan);
    assert.match(fallbackText(quick),/Exercícios: Pratique/);
    assert.equal(recognizesRich(question),true);
    assert.equal(recognizesRich("Compare imagens e PDFs"),true);
    for(const s of ["Olá, tudo bem?","Faça deploy do projeto","menu da IA"])assert.equal(recognizesRich(s),false);
});
test("reject hidden actions, invalid formats, duplicate choices and unsupported media",()=>{
    for(const bad of [
        {...quick,command:"deploy"},
        {...quick,options:[{...quick.options[0],id:"deploy"},quick.options[1]]},
        {...quick,options:[{...quick.options[0],answer:"https://example.invalid"},quick.options[1]]},
        {...quick,options:[{...quick.options[0],label:"\nOi"},quick.options[1]]},
        {...quick,options:[quick.options[0],quick.options[0]]},
        {...quick,options:list.options},
        {...list,options:[]},
        {...carousel,assets:["voice","https://example.invalid"]},
        {...carousel,assets:["pdf","pdf"]},
        {...textPlan,text:"x".repeat(501)},
        {...textPlan,text:"Oi @1234567"},
        {...textPlan,recipient:"555@s.whatsapp.net"},
        {format:"shell",text:"test"}
    ])assert.equal(parsePlan(JSON.stringify(bad)),null);
    assert.equal(parsePlan("invalid JSON"),null);
    assert.equal(parsePlan("x".repeat(8001)),null);
});
test("one isolated model request only for verified eligible direct text",async()=>{
    let asks=0,delivered=0;
    const owner=ctx();
    const run=createRichResponse({ask:async(messages)=>{
        asks++;assert.equal(messages.length,2);assert.equal(messages[0].role,"system");
        assert.match(messages[0].content,/Não execute ações/);
        assert.deepEqual(messages[1],{role:"user",content:question});
        return {text:JSON.stringify(quick)};
    },deliver:async(c,p)=>{delivered++;assert.equal(c.chat,owner.chat);assert.deepEqual(p,quick);return true;}});
    for(const bad of [{...owner,isOwner:false},{...owner,naturalOwnerVerified:false},{...owner,isCommand:true},{...owner,isInternal:true},{...owner,text:"Olá"}, {...owner,message:{...owner.message,message:{imageMessage:{caption:question}}}}, {...owner,message:{...owner.message,message:{extendedTextMessage:{text:question,contextInfo:{quotedMessage:{conversation:"anterior"}}}}}}])assert.equal(await run(bad),false);
    assert.equal(asks,0);
    assert.equal(await run(owner),true);
    assert.equal(asks,1);assert.equal(delivered,1);assert.equal(owner.sent.length,0);
});
test("text plan and malformed or failed provider output remain isolated",async()=>{
    const owner=ctx();
    for(const ask of [async()=>({text:JSON.stringify(textPlan)}),async()=>({text:"{invalid SECRET}"}),async()=>{throw Error("SECRET");}]){
        const run=createRichResponse({ask,deliver:async()=>{throw Error("should not deliver");}});
        assert.equal(await run(owner),true);
    }
    assert.equal(owner.sent.length,3);
    assert.equal(owner.sent[0][1].text,textPlan.text);
    for(const msg of owner.sent.slice(1)){assert.match(msg[1].text,/Não consegui estruturar/);assert.doesNotMatch(msg[1].text,/SECRET/);}
    const blocked=createRichResponse({ask:async()=>({text:JSON.stringify(quick)}),deliver:async()=>false});
    assert.equal(await blocked(owner),true);
});
test("generated selections are read-only, scoped, bound to offered options, and single use",async()=>{
    const owner=ctx(),events=[];
    const menu=createRichMenu({getSettings:()=>({mode:"owner"}),sendMenu:async(_c,input,opts)=>events.push({input,token:opts.richToken})});
    assert.equal(await menu.presentPlan(owner,quick),true);
    const {input,token}=events[0];
    assert.deepEqual(input.buttons,[{id:"optiona",label:"Exercícios"},{id:"optionb",label:"Projetos"}]);
    const decoded=verifyMenuWire(menuContent("richhelp",input,{richToken:token}),proto.Message);
    const button=decoded.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons[1];
    const id=JSON.parse(button.buttonParamsJson).id;
    assert.deepEqual(parseAction(id),{token,action:"optionb"});
    for(const bad of ["optione","voice","back","close"])assert.equal(await menu.select(owner,"rich_menu|"+token+"|"+bad),false);
    assert.equal(await menu.select(ctx(owner.chat,"444@s.whatsapp.net"),id),false);
    assert.equal(await menu.select(owner,id),true);
    assert.equal(owner.sent[0][1].text,quick.options[1].answer);
    assert.equal(await menu.select(owner,id),false);
    assert.equal(await menu.presentPlan(owner,list),true);
    assert.equal(events[1].input.rows.length,4);
    assert.equal(await menu.presentPlan(owner,{...quick,command:"deploy"}),false);
});
test("selected carousel uses local cards and native fallback preserves explanations",async()=>{
    const owner=ctx(),events=[];
    const menu=createRichMenu({getSettings:()=>({mode:"owner"}),sendCarousel:async(_c,input,opts)=>events.push({input,token:opts.richToken}),sendMenu:async()=>{}});
    assert.equal(await menu.presentPlan(owner,carousel),true);
    assert.deepEqual(events[0].input.cards.map(c=>c.asset),["voice","pdf"]);
    assert.equal(await menu.select(owner,"rich_menu|"+events[0].token+"|video"),false);
    const fallback=createRichMenu({getSettings:()=>({mode:"owner"}),sendMenu:async()=>{throw Error("fixture");}});
    assert.equal(await fallback.presentPlan(owner,list),true);
    assert.match(owner.sent[0][1].text,/Leitura: Pratique/);
});

test("numbered requests and explicit list format reach the rich planner",()=>{
    for(const prompt of [
        "Me dê cinco opções de projetos em Node.js",
        "Me dê cinco opções de projetos em Node.js em formato de lista interativa.",
        "Me dê 5 opções de projetos em Node.js em lista interativa",
        "Liste três alternativas para estudar",
        "Me dê duas sugestões de projetos",
        "Liste cinco projetos de Node.js em lista interativa"
    ])assert.equal(recognizesRich(prompt),true,prompt);
    assert.equal(recognizesRich("Me dê cinco minutos"),false);
});
