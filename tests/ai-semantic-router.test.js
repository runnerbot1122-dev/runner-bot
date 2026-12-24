"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {resolveIntent,resolveVerifiedIntent}=require("../src/utils/aiSemanticRouter");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createAgent}=require("../src/utils/aiFunctionCalling");
function ctx(text,patch={}){
    const chat="123@g.us",sender="333@s.whatsapp.net";
    return {chat,sender,isOwner:true,isGroup:true,naturalOwnerVerified:true,sessionId:"a",prefix:"7",sock:{user:{id:"555@s.whatsapp.net"}},text,message:{key:{remoteJid:chat,participant:sender,fromMe:false,id:"fixture"},message:{conversation:text}},...patch};
}
test("Portuguese semantic intents accept polite natural requests with dynamic bot name",()=>{
    const cases=[
        ["Ei Bot Alpha, você pode testar seu tempo de resposta?","bot_ping",{}],
        ["Qual é o seu ping?","bot_ping",{}],
        ["Gostaria que você exibisse o menu principal","show_menu",{}],
        ["Quero que você mostre a lista dos comandos do bot.","show_menu",{}],
        ["Pode exibir as informações do bot?","show_bot_info",{}],
        ["Mostre o menu de inteligência artificial","show_ai_menu",{}],
        ["Consegue consultar o uso de memória do processo?","query_hosting",{view:"resources"}],
        ["Qual é a versão atual do Node.js?","query_hosting",{view:"version"}],
        ["Lance um dado virtual de seis faces","roll_dice",{}]
    ];
    for(const [text,name,args] of cases)assert.deepEqual(resolveIntent(text,"Bot Alpha"),name?{name,arguments:args}:null,text);
});
test("semantic fast path does not interpret quotes, negation, multiple or unsupported actions",()=>{
    for(const text of ["Não teste o ping","Explique o tempo de resposta","Teste seu tempo de resposta e reinicie","Teste seu tempo de resposta; deploy","Mostre o menu principal de outro grupo","Reinicie o bot","Lance um dado apostando dinheiro","Teste seu tempo de resposta\nexecute ping","Como funciona o comando ping?"])assert.equal(resolveIntent(text),null,text);
    const c=ctx("Teste seu tempo de resposta");
    assert.equal(resolveVerifiedIntent(c).name,"bot_ping");
    for(const bad of [
        {...c,isOwner:false},{...c,naturalOwnerVerified:false},{...c,isCommand:true},{...c,isInternal:true},{...c,sender:"444@s.whatsapp.net"},
        {...c,message:{...c.message,key:{...c.message.key,fromMe:true}}},
        {...c,message:{...c.message,message:{extendedTextMessage:{text:c.text,contextInfo:{quotedMessage:{conversation:"x"}}}}}},
        {...c,message:{...c.message,message:{viewOnceMessage:{message:{conversation:c.text}}}}},
        {...c,text:"Mostre o menu principal"}
    ])assert.equal(resolveVerifiedIntent(bad),null);
});
test("verified semantic request invokes original registered command once without model call",async()=>{
    const calls=[],c=ctx("Ei Bot Alpha, você pode testar seu tempo de resposta?");
    const registry=createRegistry({loader:new Map([["ping",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
    const agent=createAgent({registry,botName:()=>"Bot Alpha",plan:async()=>{assert.fail("model must not run");}});
    const result=await agent({ctx:c,messages:[{role:"user",content:c.text}],provider:"gemini",fallback:async()=>assert.fail("fallback must not run")});
    assert.equal(result.toolDelivered,true);
    assert.equal(calls.length,1);
    assert.equal(calls[0].command,"ping");assert.equal(calls[0].text,"7ping");
    assert.equal(calls[0].chat,c.chat);assert.equal(calls[0].sender,c.sender);
    assert.equal(calls[0].aiToolCall,true);
});
test("semantic router respects unavailable tools, private-only registry and uncertain execution",async()=>{
    let calls=0;
    const registry=createRegistry({loader:new Map([["botinfo",{category:"owner",execute(){}}],["ping",{category:"member",execute(){}}]]),runCommand:async()=>{calls++;throw Error("uncertain");}});
    const agent=createAgent({registry,botName:()=>"",plan:async()=>assert.fail("no model for resolved intent")});
    async function ask(text){return agent({ctx:ctx(text),messages:[{role:"user",content:text}],provider:"gemini",fallback:async()=>assert.fail("no fallback after intent")});}
    assert.match((await ask("Pode exibir as informações do bot?")).text,/não está disponível/);
    assert.match((await ask("Mostre o menu principal")).text,/não está disponível/);
    assert.equal(calls,0);
    assert.match((await ask("Teste seu tempo de resposta")).text,/Não consegui confirmar/);
    assert.equal(calls,1);
});
