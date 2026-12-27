"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {splitResponse,createDelivery}=require("../src/utils/aiProgressiveDelivery");
const long=("O ciclo da água envolve evaporação, condensação e precipitação. ").repeat(14).trim();
const chat="123-456@g.us",sender="333@s.whatsapp.net",key={remoteJid:chat,fromMe:true,id:"new-bot-message"};
const branding={forwardingScore:1,isForwarded:true,forwardedNewsletterMessageInfo:{newsletterJid:"123@newsletter",serverMessageId:12,newsletterName:"Teste",contentType:"UPDATE"}};
const ctx=send=>({chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,message:{key:{remoteJid:chat,participant:sender,fromMe:false,id:"req"}},sock:{sendMessage:send}});
test("preserves completed answer exactly and bounds edits",()=>{
 const frames=splitResponse(long);assert.equal(frames.length,3);assert.equal(frames.at(-1),long);
 for(let i=1;i<frames.length;i++)assert.ok(frames[i].startsWith(frames[i-1]));
 for(const text of ["Curto",long+" https://example.org",long+" *formatação*",long+" \x60código\x60"])assert.deepEqual(splitResponse(text),[text]);
});
test("real completed answer edits only its own key and keeps channel",async()=>{
 const sent=[],waits=[];const run=createDelivery({channel:()=>branding,wait:async n=>waits.push(n),log:()=>{}});
 const c=ctx(async(...a)=>{sent.push(a);return {key};});const r=await run(c,long);
 assert.deepEqual(r,{ok:true,format:"progressive",edits:2,key});assert.equal(sent.length,3);assert.deepEqual(waits,[1500,1500]);
 assert.equal(sent[0][2].quoted,c.message);assert.equal(sent.at(-1)[1].text,long);
 for(const a of sent){assert.deepEqual(a[1].contextInfo,branding);assert.equal(a[0],chat);}
 for(const a of sent.slice(1))assert.deepEqual(a[1].edit,key);
});
test("unverified owners and short answers are delivered once",async()=>{
 const sent=[];const run=createDelivery({channel:()=>branding,wait:async()=>assert.fail("edit delay"),log:()=>{}});
 const c=ctx(async(...a)=>{sent.push(a);return {key};});
 await run({...c,naturalOwnerVerified:false},long);await run(c,"Olá!");
 assert.equal(sent.length,2);assert.equal(sent[0][1].contextInfo,undefined);assert.deepEqual(sent[1][1].contextInfo,branding);
});
test("uncertain edit failures do not resend or edit foreign keys",async()=>{
 let n=0;const run=createDelivery({channel:()=>null,wait:async()=>{},log:()=>{}});
 const c=ctx(async()=>{n++;if(n===2)throw Error("uncertain");return {key};});
 assert.equal((await run(c,long)).code,"edit_submission_failed");assert.equal(n,2);
 const bad=ctx(async()=>{n++;return {key:{...key,remoteJid:"999@g.us"}};});
 assert.equal((await run(bad,long)).code,"edit_key_unverified");assert.equal(n,3);
});

test("occasional verified sender mention is atomic and preserves channel context",async()=>{
 const sent=[],run=createDelivery({channel:()=>branding,wait:async()=>assert.fail("mention must be atomic"),log:()=>{}});
 const c=ctx(async(...a)=>{sent.push(a);return {key};});
 c.sender="333333333@s.whatsapp.net";c.message.key.participant=c.sender;
 await run(c,"@333333333, "+long,{mentions:[c.sender]});
 assert.equal(sent.length,1);assert.deepEqual(sent[0][1].mentions,[c.sender]);assert.deepEqual(sent[0][1].contextInfo,branding);
 await run(c,"@444444444, "+long,{mentions:["444444444@s.whatsapp.net"]});
 assert.equal(sent[1][1].mentions,undefined);
});
