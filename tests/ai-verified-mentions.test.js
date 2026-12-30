"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {buildPayload}=require("../src/utils/aiVerifiedMentions");
const meta="867051314767696@bot",lid="123456789012345@lid",sender="333333333@s.whatsapp.net",chat="12345-67890@g.us";
const ctx={chat,sender,isGroup:true,message:{key:{id:"in",remoteJid:chat,participant:sender,fromMe:false},message:{extendedTextMessage:{text:"Oi",contextInfo:{mentionedJid:[meta,lid]}}}},sock:{user:{id:"555555555@s.whatsapp.net"}}};
test("model mention tokens are bound to current actual metadata, not generated recipient arrays",()=>{
 const text="Fala @867051314767696 e @123456789012345, @777777777.";
 assert.deepEqual(buildPayload(ctx,{text,mentions:["777777777@s.whatsapp.net"]}),{text:"Fala @867051314767696 e @123456789012345, essa pessoa.",mentions:[meta,lid]});
 assert.deepEqual(buildPayload(ctx,{text:"@333333333, resposta."}),{text:"@333333333, resposta.",mentions:[sender]});
 assert.deepEqual(buildPayload({...ctx,isInternal:true},{text:"@867051314767696"}),{text:"Meta AI"});
});
test("actual gitplog message codec preserves verified bot and LID mentions",async()=>{
 const sdk=require("gitplog");
 const payload=buildPayload(ctx,{text:"Oi @867051314767696 e @123456789012345!"});
 const wire=await sdk.generateWAMessage(chat,payload,{userJid:"555555555@s.whatsapp.net"});
 const decoded=sdk.proto.Message.decode(sdk.proto.Message.encode(wire.message).finish());
 assert.deepEqual(Array.from(decoded.extendedTextMessage.contextInfo.mentionedJid),[meta,lid]);
});

test("the bot's own verified mention is identity context, not another contact",()=>{
 const {ownMentionContext}=require("../src/utils/aiVerifiedMentions");
 const own="555555555@s.whatsapp.net";
 const c={...ctx,message:{...ctx.message,message:{extendedTextMessage:{text:"ele é o @555555555",contextInfo:{mentionedJid:[own]}}}}};
 assert.match(ownMentionContext(c,"Berserk"),/são menções a você, o bot "Berserk"/);
 assert.equal(ownMentionContext(ctx,"Berserk"),"");
 assert.equal(ownMentionContext({...c,isInternal:true},"Berserk"),"");
 const result=buildPayload(c,{text:"Eu sou @555555555."});
 assert.equal(result.mentions,undefined);assert.doesNotMatch(result.text,/555555555|essa pessoa/);
});
