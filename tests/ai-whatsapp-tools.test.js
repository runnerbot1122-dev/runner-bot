"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRegistry,hasStickerMedia,getRegistry}=require("../src/utils/aiCommandRegistry");
const {createAgent,directCall}=require("../src/utils/aiFunctionCalling");
const chat="123@g.us";
const ctx={chat,sender:"123@s.whatsapp.net",prefix:"7",sock:{},isGroup:true,isOwner:true,sessionId:"bot",message:{key:{id:"message",fromMe:false,remoteJid:chat},message:{conversation:"oi"}}};
const media={fileLength:1000,mimetype:"image/jpeg"};
function quote(content,info={}){
    return {...ctx,message:{...ctx.message,message:{extendedTextMessage:{text:"faz uma figurinha",contextInfo:{stanzaId:"quoted",quotedMessage:content,...info}}}}};
}
function attachment(content){
    return {...ctx,message:{...ctx.message,message:content}};
}
function fixture(status="completed"){
    const calls=[];
    const loader=new Map([["fig",{category:"member",execute(){}}],["botinfo",{category:"owner",execute(){}}],["menuia",{category:"menu",execute(){}}]]);
    return {calls,registry:createRegistry({loader,runCommand:async c=>{calls.push(c);return {status};}})};
}
test("ordinary current and quoted media are recognized including real protobuf instances",()=>{
    const {proto}=require("@whiskeysockets/baileys");
    for(const c of [
        attachment({imageMessage:media}),
        quote({imageMessage:media}),
        quote({videoMessage:{fileLength:1000,seconds:10}}),
        quote({audioMessage:{fileLength:1000,seconds:10}}),
        attachment(proto.Message.fromObject({imageMessage:media}))
    ])assert.equal(hasStickerMedia(c),true);
});
test("no media, view-once, disappearing, cross-chat, oversized and long media rejected",()=>{
    for(const c of [
        ctx,attachment({imageMessage:{...media,viewOnce:true}}),
        quote({viewOnceMessage:{message:{imageMessage:media}}}),
        quote({ephemeralMessage:{message:{imageMessage:media}}}),
        quote({imageMessage:media},{expiration:86400}),
        quote({imageMessage:media},{remoteJid:"456@g.us"}),
        quote({imageMessage:media},{stanzaId:""}),
        quote({imageMessage:{fileLength:0}}),
        quote({imageMessage:{fileLength:11*1024*1024}}),
        quote({videoMessage:{fileLength:1000,seconds:31}}),
        quote({audioMessage:{fileLength:1000}}),
        attachment({audioMessage:{fileLength:1000,seconds:5}})
    ])assert.equal(hasStickerMedia(c),false);
});
test("registry exposes media only with valid original message and bot info only in private",async()=>{
    const {registry,calls}=fixture();
    assert.deepEqual(registry.list(ctx).map(t=>t.name),["show_ai_menu"]);
    const q=quote({imageMessage:media});
    assert.ok(registry.list(q).some(t=>t.name==="make_sticker"));
    await registry.execute(q,{name:"make_sticker",arguments:{}});
    assert.equal(calls[0].command,"fig");assert.equal(calls[0].message,q.message);
    await assert.rejects(registry.execute(ctx,{name:"make_sticker",arguments:{}}),{code:"unknown_tool"});
    await assert.rejects(registry.execute(ctx,{name:"show_bot_info",arguments:{}}),{code:"unknown_tool"});
    const pv={...ctx,chat:"123@s.whatsapp.net",isGroup:false,message:{...ctx.message,key:{...ctx.message.key,remoteJid:"123@s.whatsapp.net"}}};
    assert.ok(registry.list(pv).some(t=>t.name==="show_bot_info"));
    await registry.execute(pv,{name:"show_bot_info",arguments:{}});
    assert.equal(calls[1].command,"botinfo");
    await assert.rejects(registry.execute({...q,isOwner:false},{name:"make_sticker",arguments:{}}),{code:"forbidden"});
    await assert.rejects(registry.execute(q,{name:"make_sticker",arguments:{url:"https://example.invalid"}}),{code:"invalid_arguments"});
    assert.equal(calls.length,2);
});
test("direct sticker request and handled failure do not generate duplicate model output",async()=>{
    assert.deepEqual(directCall("Bot Alpha, faz uma figurinha aí","Bot Alpha"),{name:"make_sticker",arguments:{}});
    assert.equal(directCall("não faça uma figurinha","Bot Alpha"),null);
    assert.deepEqual(directCall("execute o comando menuia","Bot Alpha"),{name:"show_ai_menu",arguments:{}});
    const {registry,calls}=fixture("handled_error");
    const agent=createAgent({registry,botName:()=>"Bot Alpha",plan:async()=>{throw Error("unexpected planner");}});
    const q=quote({imageMessage:media});
    const result=await agent({ctx:{...q,text:"faz uma figurinha"},messages:[],provider:"gemini",fallback:async()=>{throw Error("unexpected fallback");}});
    assert.equal(result.toolDelivered,true);assert.match(result.text,/falha/);assert.equal(calls.length,1);
});
test("real loader resolves new tools by original categories",()=>{
    const names=getRegistry().list(quote({imageMessage:media})).map(t=>t.name);
    assert.ok(names.includes("make_sticker"));assert.ok(names.includes("show_ai_menu"));assert.ok(!names.includes("show_bot_info"));
    const pv={...ctx,chat:"123@s.whatsapp.net",isGroup:false};
    assert.ok(getRegistry().list(pv).some(t=>t.name==="show_bot_info"));
});
