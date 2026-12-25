"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {DEMO,validFrames,createProgressivePilot}=require("../src/utils/progressiveTextPilot");
const chat="123-456@g.us",sender="333@s.whatsapp.net",key={remoteJid:chat,id:"bot-created",fromMe:true};
function ctx(send){return {chat,sender,isGroup:true,isOwner:true,message:{key:{remoteJid:chat,participant:sender,id:"request",fromMe:false}},sock:{sendMessage:send}};}
test("progressive pilot sends one message and three edits to its exact own key",async()=>{
 const sent=[],delays=[],logs=[];
 const run=createProgressivePilot({channel:()=>null,wait:async ms=>delays.push(ms),log:s=>logs.push(s)});
 const c=ctx(async(...args)=>{sent.push(args);return {key};});
 const r=await run(c);
 assert.deepEqual(r,{ok:true,edits:3,delivery:"not_verified"});
 assert.deepEqual(delays,[1500,1500,1500]);assert.equal(sent.length,4);
 assert.deepEqual(sent[0],[chat,{text:DEMO[0]},{quoted:c.message}]);
 for(let i=1;i<4;i++)assert.deepEqual(sent[i],[chat,{text:DEMO[i],edit:key}]);
 assert.deepEqual(logs,["EDIT_SUBMITTED 3"]);
});
test("rejects nonowner, tool calls and invalid frames before any sends",async()=>{
 let calls=0;const c=ctx(async()=>{calls++;});
 const run=createProgressivePilot({channel:()=>null,wait:async()=>{},log:()=>{}});
 assert.equal((await run({...c,isOwner:false})).code,"forbidden");
 assert.equal((await run({...c,aiToolCall:true})).code,"forbidden");
 assert.equal((await run(c,["hi","different"])).code,"invalid_frames");
 assert.equal(validFrames(["a","a"]),false);assert.equal(calls,0);
});
test("never edits a returned key from another chat or a non-own key",async()=>{
 for(const bad of [{...key,remoteJid:"999@g.us"},{...key,fromMe:false},{...key,id:""}]){
  let calls=0;
  const run=createProgressivePilot({channel:()=>null,wait:async()=>{},log:()=>{}});
  assert.equal((await run(ctx(async()=>{calls++;return {key:bad};}))).code,"edit_key_unverified");
  assert.equal(calls,1);
 }
});
test("edit failure stops without resend and releases lock",async()=>{
 let calls=0;const run=createProgressivePilot({channel:()=>null,wait:async()=>{},log:()=>{}});
 const c=ctx(async()=>{calls++;if(calls===2)throw Error("uncertain");return {key};});
 assert.equal((await run(c)).code,"edit_submission_failed");assert.equal(calls,2);
 assert.equal((await run(c)).ok,true);assert.equal(calls,6);
});
test("concurrent tests do not create multiple edit sequences",async()=>{
 let release;const gate=new Promise(r=>{release=r;});let calls=0;
 const run=createProgressivePilot({channel:()=>null,wait:()=>gate,log:()=>{}});
 const c=ctx(async()=>{calls++;return {key};});
 const first=run(c);
 try{assert.equal((await run(c)).code,"busy");assert.equal(calls,1);}
 finally{release();await first;}
 assert.equal(calls,4);
});

const channelFixture={forwardingScore:1,isForwarded:true,forwardedNewsletterMessageInfo:{newsletterJid:"123456@newsletter",serverMessageId:42,newsletterName:"Canal de teste",contentType:"UPDATE"}};
test("channel context stays identical for all edits and the original message",async()=>{
 const sent=[];let reads=0;
 const run=createProgressivePilot({channel:()=>{reads++;return channelFixture;},wait:async()=>{},log:()=>{}});
 assert.equal((await run(ctx(async(...a)=>{sent.push(a);return {key};}))).ok,true);
 assert.equal(reads,1);assert.equal(sent.length,4);
 for(const a of sent)assert.deepEqual(a[1].contextInfo,channelFixture);
 for(const a of sent.slice(1))assert.deepEqual(a[1].edit,key);
});
test("invalid channel record is ignored",()=>{
 const {withChannel}=require("../src/utils/responseChannelContext");
 const payload={text:"ordinary"};
 assert.equal(withChannel(payload,{forwardedNewsletterMessageInfo:{newsletterJid:"123@s.whatsapp.net",serverMessageId:1,newsletterName:"X"}}),payload);
 const original={text:"ordinary",contextInfo:{stanzaId:"quote",mentionedJid:["123@s.whatsapp.net"]}};
 const branded=withChannel(original,channelFixture);
 assert.equal(branded.contextInfo.stanzaId,"quote");assert.equal(branded.contextInfo.forwardedNewsletterMessageInfo.newsletterJid,"123456@newsletter");
 assert.equal(original.contextInfo.forwardedNewsletterMessageInfo,undefined);
});
