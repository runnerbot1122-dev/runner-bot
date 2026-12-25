"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {candidateModel,prepareCandidate,createRichPilot}=require("../src/utils/aiRichNativePilot");
const id="12345678-1234-1234-1234-123456789abc";
test("candidate keeps original table values with title and parallel markdown cells",()=>{
 const model=candidateModel(id),table=model.sections[1].view_model.primitive;
 assert.equal(model.response_id,id);assert.equal(table.title,"Comparação de recursos");
 assert.equal(table.rows.length,4);assert.equal(table.rows[0].is_header,true);
 for(const row of table.rows)assert.deepEqual(row.markdown_cells.map(c=>c.text),row.cells);
});
test("actual installed SDK preserves candidate JSON in wire serialization",()=>{
 const sdk=require("@whiskeysockets/baileys");
 const result=prepareCandidate({baileys:sdk});
 assert.ok(result.bytes>0);assert.equal(result.channel,false);
 const rich=result.message.message.botForwardedMessage.message.richResponseMessage;
 const decoded=JSON.parse(Buffer.from(rich.unifiedResponse.data).toString("utf8"));
 assert.equal(decoded.sections[1].view_model.primitive.title,"Comparação de recursos");
 assert.ok(!rich.contextInfo?.forwardedAiBotMessageInfo);
});
const chat="123-456@g.us",sender="333@s.whatsapp.net";
const ctx=relay=>({isOwner:true,isGroup:true,chat,sender,message:{key:{remoteJid:chat,participant:sender,fromMe:false,id:"request"}},sock:{user:{id:"555@s.whatsapp.net"},relayMessage:relay}});
const sample={message:{message:{fixture:true},key:{id:"created"}},bytes:123,channel:false};
test("codec mode never relays; explicit send relays once",async()=>{
 const sent=[];const c=ctx(async(...a)=>sent.push(a));
 const run=createRichPilot({prepare:()=>sample,channel:()=>null,log:()=>{}});
 assert.equal((await run(c,"codec")).status,"encoded");assert.equal(sent.length,0);
 assert.equal((await run(c,"enviar")).status,"submitted_unverified");assert.deepEqual(sent,[[chat,sample.message.message,{messageId:"created"}]]);
 assert.equal((await run({...c,isOwner:false},"enviar")).code,"forbidden");assert.equal(sent.length,1);
});
test("invalid codec never relays, uncertain submission never retries",async()=>{
 let n=0;const c=ctx(async()=>{n++;throw Error("network");});
 const fail=createRichPilot({prepare:()=>{throw Error("codec");},channel:()=>null,log:()=>{}});
 assert.equal((await fail(c,"enviar")).code,"codec_not_verified");assert.equal(n,0);
 const run=createRichPilot({prepare:()=>sample,channel:()=>null,log:()=>{}});
 assert.equal((await run(c,"enviar")).code,"submission_uncertain");assert.equal(n,1);
});

test("semcanal isolates channel attribution without changing the candidate or destination",async()=>{
 let reads=0;const calls=[],prepared=[];
 const c=ctx(async(...a)=>calls.push(a));
 const run=createRichPilot({prepare:options=>{prepared.push(options);return sample;},channel:()=>{reads++;return {forwardingScore:1,isForwarded:true,forwardedNewsletterMessageInfo:{newsletterJid:"123@newsletter",serverMessageId:42,newsletterName:"Teste",contentType:"UPDATE"}};},log:()=>{}});
 assert.equal((await run(c,"semcanal")).status,"submitted_unverified");
 assert.equal(reads,0);assert.equal(calls.length,1);assert.equal(prepared[0].channel,null);assert.equal(prepared[0].chat,chat);
 assert.equal((await run(c,"enviar")).status,"submitted_unverified");assert.equal(reads,1);assert.equal(calls.length,2);assert.ok(prepared[1].channel.forwardedNewsletterMessageInfo);
});
