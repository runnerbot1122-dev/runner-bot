"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRichMenu,recognizes,parseAction,MENU,TTL}=require("../src/utils/aiRichMenu");
const {menuContent,verifyMenuWire}=require("../src/utils/aiDraftMenu");
const {proto}=require("@whiskeysockets/baileys");
function ctx(chat="123-456@g.us",sender="333@s.whatsapp.net",sessionId="a"){
    const sent=[];
    return {chat,sender,sessionId,isOwner:true,isGroup:true,naturalOwnerVerified:true,text:"menu da ia",message:{key:{id:"fixture",fromMe:false,remoteJid:chat,participant:sender}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...args)=>sent.push(args)},sent};
}
test("native list uses the existing carousel and isolated callback IDs",()=>{
    const token="a".repeat(32),media={imageMessage:{url:"https://example.invalid/fixture",directPath:"/fixture"}};
    const content=menuContent("richhelp",MENU,{richToken:token,media});
    const decoded=verifyMenuWire(content,proto.Message);
    const button=decoded.interactiveMessage.carouselMessage.cards[0].nativeFlowMessage.buttons[0];
    assert.equal(button.name,"single_select");
    const rows=JSON.parse(button.buttonParamsJson).sections[0].rows;
    assert.equal(rows.length,5);
    for(const row of rows)assert.equal(parseAction(row.id).token,token);
    assert.throws(()=>menuContent("other",MENU,{richToken:token,media}),/invalid_menu_token/);
    assert.throws(()=>menuContent("richhelp",MENU,{richToken:token,previewToken:token,media}),/invalid_menu_token/);
    assert.equal(parseAction("rich_menu|"+token+"|deploy"),null);
});
test("menu opens only on explicit verified-owner help and scopes one-use selection",async()=>{
    let token,opens=0;
    const menu=createRichMenu({getSettings:()=>({mode:"owner"}),sendMenu:async(c,input,opts)=>{opens++;token=opts.richToken;assert.equal(c.command,"richhelp");assert.equal(input.rows.length,5);}});
    const owner=ctx();
    assert.equal(recognizes("Mostre suas funcionalidades!"),true);
    assert.equal(recognizes("Faça um deploy"),false);
    assert.equal(await menu.open({...owner,naturalOwnerVerified:false}),false);
    assert.equal(await menu.open({...owner,isCommand:true}),false);
    assert.equal(await menu.open({...owner,text:"Olá"}),false);
    assert.equal(await menu.open(owner),true);
    assert.equal(opens,1);
    const id="rich_menu|"+token+"|pdf";
    for(const other of [ctx("999@g.us"),ctx(owner.chat,"444@s.whatsapp.net"),ctx(owner.chat,owner.sender,"b"),{...owner,isOwner:false},{...owner,naturalOwnerVerified:false}])assert.equal(await menu.select(other,id),false);
    assert.equal(await menu.select(owner,id),true);
    assert.match(owner.sent[0][1].text,/PDF/);
    assert.equal(await menu.select(owner,id),false);
    assert.equal(owner.sent.length,1);
});
test("expired and replaced menus cannot be selected; mode off blocks all actions",async()=>{
    let time=0,token,mode="owner";
    const menu=createRichMenu({now:()=>time,getSettings:()=>({mode}),sendMenu:async(_c,_input,opts)=>{token=opts.richToken;}});
    const owner=ctx();
    await menu.open(owner);const expired="rich_menu|"+token+"|voice";
    time+=TTL;assert.equal(await menu.select(owner,expired),false);
    await menu.open(owner);const old="rich_menu|"+token+"|voice";
    await menu.open(owner);const current="rich_menu|"+token+"|voice";
    assert.equal(await menu.select(owner,old),false);
    mode="off";
    assert.equal(await menu.open(owner),false);
    assert.equal(await menu.select(owner,current),false);
});
test("native menu rejection falls back to plain local help",async()=>{
    const owner=ctx();
    const menu=createRichMenu({getSettings:()=>({mode:"owner"}),sendMenu:async()=>{throw Error("fixture");}});
    assert.equal(await menu.open(owner),true);
    assert.equal(owner.sent.length,1);
    assert.match(owner.sent[0][1].text,/Documentos PDF/);
    assert.match(owner.sent[0][1].text,/Conversação por voz/);
});

test("handler admits empty-text rich selections before verified-owner dispatch",async()=>{
    const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
    const source=fs.readFileSync(path.join(__dirname,"../src/core/handler.js"),"utf8");
    // Exercise the actual production guard with the WhatsApp native-flow reply shape.
    const guard=source.split("\n").find(line=>line.includes("!texto && !buttonId && !previewMenuId")&&line.includes("!naturalVoiceCandidate")&&line.includes("return;"));
    assert.ok(guard,"handler early-return guard must be present");
    const token="a".repeat(32),id="rich_menu|"+token+"|voice";
    const message={interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id})}}};
    const parsed=JSON.parse(message.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson).id;
    assert.equal(parseAction(parsed).action,"voice");
    const fixture={texto:"",buttonId:null,previewMenuId:null,richMenuId:parsed,isStatusMentionForReturn:false,isCallLogForReturn:false,naturalVoiceCandidate:false};
    const reachesDispatch=vars=>vm.runInNewContext("(function(){"+guard+"\nreturn true;})()",vars);
    assert.equal(reachesDispatch(fixture),true);
    assert.equal(reachesDispatch({...fixture,richMenuId:null}),undefined);
    assert.equal(reachesDispatch({...fixture,richMenuId:null,previewMenuId:"fixture"}),true);
    assert.ok(source.indexOf("if(richMenuId){")>source.indexOf(guard));
    assert.match(source,/if\(authorized\)await require\("\.\.\/utils\/aiRichMenu"\)\.richMenu\.select\(\{\.\.\.authorized,naturalOwnerVerified:true\},richMenuId\)/);
});

test("quick reply wire preserves buttons and native callback IDs",()=>{
    const {QUICK,recognizesQuick}=require("../src/utils/aiRichMenu");
    const token="b".repeat(32);
    const content=menuContent("richhelp",QUICK,{richToken:token});
    const decoded=verifyMenuWire(content,proto.Message);
    const buttons=decoded.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons;
    assert.equal(buttons.length,3);
    for(const b of buttons){
        assert.equal(b.name,"quick_reply");
        const params=JSON.parse(b.buttonParamsJson);
        assert.equal(parseAction(params.id).token,token);
        assert.ok(params.display_text);
    }
    assert.equal(recognizesQuick("Opções rápidas!"),true);
    assert.equal(recognizesQuick("menu rápido"),true);
    assert.equal(recognizesQuick("execute um comando"),false);
});
test("quick reply navigation binds each action to the actual offered options and consumes the token",async()=>{
    const owner=ctx(),sent=[];
    owner.text="menu rápido";
    const menu=createRichMenu({getSettings:()=>({mode:"owner"}),sendMenu:async(_ctx,input,opts)=>sent.push({input,token:opts.richToken})});
    assert.equal(await menu.open(owner),true);
    assert.equal(sent[0].input.buttons.length,3);
    const id=(i,action)=>"rich_menu|"+sent[i].token+"|"+action;
    for(const action of ["video","back","close"])assert.equal(await menu.select(owner,id(0,action)),false);
    assert.equal(await menu.select(ctx(owner.chat,"444@s.whatsapp.net"),id(0,"voice")),false);
    assert.equal(await menu.select(owner,id(0,"voice")),true);
    assert.match(sent[1].input.text,/mensagem de voz/);
    assert.deepEqual(sent[1].input.buttons.map(b=>b.id),["back","close"]);
    assert.equal(await menu.select(owner,id(0,"voice")),false);
    assert.equal(await menu.select(owner,id(1,"pdf")),false);
    assert.equal(await menu.select(owner,id(1,"back")),true);
    assert.equal(sent[2].input.rows.length,5);
    assert.equal(await menu.select(owner,id(2,"close")),false);
    assert.equal(await menu.select(owner,id(2,"pdf")),true);
    assert.match(owner.sent[0][1].text,/PDF/);
});
test("quick reply close and failed navigation have safe local text responses",async()=>{
    const owner=ctx();owner.text="opções rápidas";
    let token,calls=0;
    const menu=createRichMenu({getSettings:()=>({mode:"owner"}),sendMenu:async(_ctx,_input,opts)=>{token=opts.richToken;calls++;}});
    await menu.open(owner);
    await menu.select(owner,"rich_menu|"+token+"|pdf");
    const close="rich_menu|"+token+"|close";
    assert.equal(await menu.select(owner,close),true);
    assert.equal(await menu.select(owner,close),false);
    assert.equal(calls,2);assert.match(owner.sent[0][1].text,/encerrada/);
    let firstToken;
    const fallback=createRichMenu({getSettings:()=>({mode:"owner"}),sendMenu:async(_ctx,_input,opts)=>{if(firstToken)throw Error("fixture");firstToken=opts.richToken;}});
    await fallback.open(owner);
    assert.equal(await fallback.select(owner,"rich_menu|"+firstToken+"|image"),true);
    assert.match(owner.sent[1][1].text,/imagem comum/);
});
