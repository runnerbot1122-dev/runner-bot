"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createPing,formatPing}=require("../src/utils/pingDelivery");
const chat="123-456@g.us",key={remoteJid:chat,id:"own-ping",fromMe:true};
const branding={forwardingScore:1,isForwarded:true,forwardedNewsletterMessageInfo:{newsletterJid:"123456@newsletter",serverMessageId:42,newsletterName:"Runner",contentType:"UPDATE"}};
const ctx=send=>({chat,message:{key:{remoteJid:chat,id:"request",fromMe:false}},sock:{sendMessage:send}});
test("ping submits one branded message and edits exactly its own key",async()=>{
 const calls=[];let reads=0;const times=[100,223.6];
 const run=createPing({now:()=>times.shift(),channel:()=>{reads++;return branding;},log:()=>{}});
 const c=ctx(async(...a)=>{calls.push(a);return {key};});
 assert.deepEqual(await run(c),{ok:true,ms:124,delivery:"submitted_unverified"});
 assert.equal(reads,1);assert.equal(calls.length,2);
 assert.deepEqual(calls[0],[chat,{text:formatPing(null),contextInfo:branding},{quoted:c.message}]);
 assert.deepEqual(calls[1],[chat,{text:formatPing(124),edit:key,contextInfo:branding}]);
 assert.equal(key.id,"own-ping");
});
test("ping works without a channel in private, LID and group chats",async()=>{
 for(const dest of ["123@s.whatsapp.net","456@lid",chat]){
  const calls=[];const c=ctx(async(...a)=>{calls.push(a);return {key:{...key,remoteJid:dest}};});
  c.chat=dest;c.message.key.remoteJid=dest;
  const run=createPing({now:()=>10,channel:()=>null,log:()=>{}});
  assert.equal((await run(c)).ms,0);
  assert.equal(calls.length,2);
  assert.equal(calls[0][1].contextInfo,undefined);
  assert.equal(calls[1][1].contextInfo,undefined);
 }
});
test("invalid channel metadata does not prevent ordinary ping",async()=>{
 const calls=[];const run=createPing({now:()=>0,channel:()=>({forwardedNewsletterMessageInfo:{newsletterJid:"123@s.whatsapp.net",serverMessageId:1,newsletterName:"Invalid"}}),log:()=>{}});
 assert.equal((await run(ctx(async(...a)=>{calls.push(a);return {key};}))).ok,true);
 assert.ok(calls.every(a=>!a[1].contextInfo));
});
test("never edits a foreign, non-own or missing message key",async()=>{
 for(const bad of [{...key,remoteJid:"999@g.us"},{...key,fromMe:false},{...key,id:""},undefined]){
  let calls=0;const run=createPing({now:()=>0,channel:()=>null,log:()=>{}});
  assert.equal((await run(ctx(async()=>{calls++;return {key:bad};}))).code,"edit_key_unverified");
  assert.equal(calls,1);
 }
});
test("initial failure and uncertain edit failure do not resend",async()=>{
 for(const failAt of [1,2]){
  let calls=0;const run=createPing({now:()=>0,channel:()=>null,log:()=>{}});
  const r=await run(ctx(async()=>{if(++calls===failAt)throw Error("uncertain");return {key};}));
  assert.equal(r.code,failAt===1?"initial_send_failed":"edit_submission_failed");
  assert.equal(calls,failAt);
 }
});
test("invalid destination or clock cannot produce a fake latency",async()=>{
 let calls=0;const c=ctx(async()=>{calls++;return {key};});
 const times=[10,5];const run=createPing({now:()=>times.shift(),channel:()=>null,log:()=>{}});
 assert.equal((await run({...c,chat:"123@newsletter"})).code,"invalid_context");
 assert.equal(calls,0);
 assert.equal((await run(c)).code,"clock_unavailable");
 assert.equal(calls,1);
});
test("concurrent pings edit only their own returned keys",async()=>{
 let sequence=0;const edits=[];
 const c=ctx(async(_chat,payload)=>{
  if(payload.edit){edits.push(payload.edit.id);return {};}
  return {key:{...key,id:"ping-"+(++sequence)}};
 });
 const run=createPing({now:()=>0,channel:()=>branding,log:()=>{}});
 const results=await Promise.all([run(c),run(c)]);
 assert.ok(results.every(r=>r.ok));assert.deepEqual(edits.sort(),["ping-1","ping-2"]);
});
