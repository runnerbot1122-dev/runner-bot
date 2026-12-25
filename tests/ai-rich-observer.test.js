"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createObserver,inspectDecoded,formatComparison}=require("../src/utils/aiRichObserver");
const chat="123-456@g.us",sender="333@s.whatsapp.net",author="444@s.whatsapp.net";
const fixture={botForwardedMessage:{message:{richResponseMessage:{messageType:1,submessages:[{messageType:2,messageText:"PRIVATE_TEXT"},{messageType:4,tableMetadata:{title:"PRIVATE_TITLE",rows:[{isHeading:true,items:["PRIVATE_A","PRIVATE_B"]},{items:["PRIVATE_C","PRIVATE_D"]}]}}]}}}};
const event=(id="table",message=fixture)=>({key:{remoteJid:chat,participant:author,id,fromMe:false},message});
function ctx(sock={},quote=true){
 return {sock,chat,sender,isOwner:true,isGroup:true,message:{key:{remoteJid:chat,participant:sender,id:"request",fromMe:false},message:quote?{extendedTextMessage:{contextInfo:{stanzaId:"table",participant:author,quotedMessage:fixture}}}:{conversation:"command"}}};
}
test("decoded original summary has dimensions, no payload values",()=>{
 const r=inspectDecoded(fixture);
 assert.equal(r.shape.status,"rich");
 assert.deepEqual(r.tables,[{titlePresent:true,rowCount:2,headerCount:1,columns:[2,2]}]);
 assert.equal(JSON.stringify(r).includes("PRIVATE"),false);
});
test("explicit arm required; exact quote compares one observed message",()=>{
 const s=createObserver(),c=ctx();
 assert.equal(s.capture(c.sock,event()),false);
 assert.equal(s.arm(c).status,"armed");
 assert.equal(s.capture(c.sock,event()),true);
 const result=s.compare(c);
 assert.equal(result.status,"compared");
 assert.deepEqual(result.original,result.quoted);
 assert.match(formatComparison(result),/igual nos campos analisados/);
 assert.doesNotMatch(formatComparison(result),/PRIVATE|444@s/);
 assert.equal(s.compare(c).status,"not_found");
});
test("quote can omit original table fields; report differences without reconstructing",()=>{
 const s=createObserver(),c=ctx();
 s.arm(c);s.capture(c.sock,event());
 c.message.message.extendedTextMessage.contextInfo.quotedMessage={conversation:"PRIVATE"};
 const result=s.compare(c);
 assert.equal(result.status,"compared");assert.equal(result.quoted,null);
 assert.match(formatComparison(result),/diferenças/);
 assert.doesNotMatch(formatComparison(result),/PRIVATE/);
});
test("scope enforced across sockets, chats and group participants",()=>{
 const s=createObserver(),c=ctx();s.arm(c);
 assert.equal(s.capture(c.sock,event()),true);
 assert.equal(s.compare({...c,sock:{}}).status,"not_found");
 c.message.message.extendedTextMessage.contextInfo.participant="555@s.whatsapp.net";
 assert.equal(s.compare(c).status,"not_found");
 c.message.message.extendedTextMessage.contextInfo.participant=author;
 c.message.message.extendedTextMessage.contextInfo.remoteJid="999@g.us";
 assert.equal(s.compare(c).status,"not_found");
});
test("expiry, stop and unauthorized calls do not retain observations",()=>{
 let time=0;const s=createObserver({now:()=>time}),c=ctx();
 assert.equal(s.arm({...c,isOwner:false}).status,"forbidden");
 assert.equal(s.arm({...c,aiToolCall:true}).status,"forbidden");
 s.arm(c);s.capture(c.sock,event());time=300000;
 assert.equal(s.compare(c).status,"not_found");
 s.arm(c);s.capture(c.sock,event());assert.equal(s.stop(c).status,"stopped");
 assert.equal(s.compare(c).status,"not_found");
});
test("ordinary, view-once, ephemeral, edit and self messages not captured",()=>{
 const s=createObserver(),c=ctx();s.arm(c);
 for(const m of [{conversation:"PRIVATE"},{viewOnceMessage:{message:fixture}},{ephemeralMessage:{message:fixture}},{protocolMessage:{editedMessage:fixture}}])assert.equal(s.capture(c.sock,event("other",m)),false);
 assert.equal(s.capture(c.sock,{...event(),key:{...event().key,fromMe:true}}),false);
});
test("bounded snapshot cache evicts oldest observation",()=>{
 const s=createObserver(),c=ctx();s.arm(c);s.capture(c.sock,event());
 for(let i=0;i<16;i++)s.capture(c.sock,event("id"+i));
 assert.equal(s.compare(c).status,"not_found");
});
