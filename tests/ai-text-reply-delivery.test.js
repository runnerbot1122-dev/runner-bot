"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createTextDelivery}=require("../src/utils/aiTextReplyDelivery");
const chat="123-456@g.us",sender="333333333@s.whatsapp.net";
const channel={forwardingScore:1,isForwarded:true,forwardedNewsletterMessageInfo:{newsletterJid:"123@newsletter",serverMessageId:12,newsletterName:"Bot de teste",contentType:"UPDATE"}};
function context(sendMessage){
 return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"synthetic",message:{key:{id:"SOURCE",remoteJid:chat,participant:sender,fromMe:false},message:{conversation:"Analise a imagem."}},sock:{user:{id:"555555555@s.whatsapp.net"},sendMessage}};
}
test("text delivery preserves configured channel, verified current mention, quote and delivered key",async()=>{
 const sent=[],delivery={key:{id:"OUTPUT",remoteJid:chat,fromMe:true}};
 const c=context(async(...args)=>{sent.push(args);return delivery;});
 const run=createTextDelivery({channel:()=>channel});
 const payload={text:"@333333333, o arquivo está correto.",mentions:[sender],contextInfo:{forwardedNewsletterMessageInfo:{newsletterJid:"999@newsletter"}}};
 assert.equal(await run(c,payload),delivery);
 assert.equal(sent.length,1);
 assert.deepEqual(sent[0],[chat,{text:payload.text,mentions:[sender],contextInfo:channel},{quoted:c.message}]);
 assert.equal(payload.contextInfo.forwardedNewsletterMessageInfo.newsletterJid,"999@newsletter");
});
test("missing channel or unverified context keeps a plain reply; foreign mentions are not attached",async()=>{
 const sent=[],c=context(async(...args)=>sent.push(args));
 const run=createTextDelivery({channel:()=>channel});
 await run({...c,naturalOwnerVerified:false},{text:"Resposta."});
 assert.deepEqual(sent[0][1],{text:"Resposta."});
 await run(c,{text:"Resposta.",mentions:["444444444@s.whatsapp.net"]});
 assert.equal(sent[1][1].mentions,undefined);
 await createTextDelivery({channel:()=>{throw Error("missing channel");}})(c,{text:"Resposta."});
 assert.deepEqual(sent[2][1],{text:"Resposta."});
});
test("uncertain text submission is attempted once and never retried by delivery helper",async()=>{
 let sends=0;
 const run=createTextDelivery({channel:()=>channel});
 await assert.rejects(run(context(async()=>{sends++;throw Error("unknown server outcome");}),{text:"Resposta."}),{code:"ai_reply_submission_uncertain"});
 assert.equal(sends,1);
});
test("installed Baileys preserves channel and mention in the actual offline protobuf message",async()=>{
 const sdk=require("@whiskeysockets/baileys");
 const c=context(async(jid,payload,options)=>{
  const wire=await sdk.generateWAMessage(jid,payload,{userJid:"555555555@s.whatsapp.net",quoted:options.quoted});
  const encoded=sdk.proto.Message.encode(wire.message).finish();
  const decoded=sdk.proto.Message.decode(encoded);
  const info=decoded.extendedTextMessage?.contextInfo;
  assert.ok(info);
  assert.equal(info.forwardedNewsletterMessageInfo?.newsletterJid,"123@newsletter");
  assert.equal(Number(info.forwardedNewsletterMessageInfo?.serverMessageId),12);
  assert.deepEqual(Array.from(info.mentionedJid),[sender]);
  assert.equal(info.stanzaId,"SOURCE");
  return wire;
 });
 await createTextDelivery({channel:()=>channel})(c,{text:"@333333333, resposta.",mentions:[sender]});
});
