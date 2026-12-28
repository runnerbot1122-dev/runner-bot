"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const recovery=require("../src/utils/aiResponseRecovery");
const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiConversation.js"),"utf8");
function fixture({ask,send,begin=()=>({history:[]}),complete=()=>{}}){
 const deliveries=[],logs=[];
 const modules={
  "./aiProviders":{askWithFallback:ask},
  "./replyNYX":async(ctx,text)=>{deliveries.push(text);if(send)await send();},
  "./aiPersonality":{store:{get:()=>({})},buildSystemPrompt:()=>"persona"},
  "./botNameStore":{getBotName:()=>"bot"},
  "./aiMemory":{scopeFor:()=>({key:"fixture"}),TTL:60000,memory:{begin,complete,abort:()=>{}}},
  "./aiTypingPresence":{withTyping:(_ctx,fn)=>fn()},
  "./aiResponseRecovery":recovery
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,require:name=>{if(!Object.hasOwn(modules,name))throw Error(name);return modules[name];},console:{error:(...args)=>logs.push(args),warn:(...args)=>logs.push(args)}});
 const ctx={chat:"fixture",sender:"fixture",text:"me explique isso",sock:{},message:{}};
 module.exports.setMode(ctx);
 return {run:()=>module.exports.processContinuousMessage(ctx),deliveries,logs};
}
test("continuous mode delivers a normal response once",async()=>{
 const f=fixture({ask:async()=>({text:"Resposta normal"})});
 assert.equal(await f.run(),true);
 assert.deepEqual(f.deliveries,["Resposta normal"]);
});
test("continuous mode uses contextual recovery without exposing upstream details",async()=>{
 const f=fixture({ask:async()=>{throw Object.assign(Error("secret fixture"),{code:"rate_limit"});}});
 assert.equal(await f.run(),true);
 assert.equal(f.deliveries.length,1);
 assert.match(f.deliveries[0],/limite de solicitações/);
 assert.doesNotMatch(f.deliveries[0],/secret|não conseguiu responder agora/i);
 assert.doesNotMatch(JSON.stringify(f.logs),/secret/);
});
test("continuous mode never repeats a possibly delivered response",async()=>{
 const f=fixture({ask:async()=>({text:"Resposta normal"}),send:async()=>{throw Object.assign(Error("secret fixture"),{code:"ai_reply_submission_uncertain"});}});
 assert.equal(await f.run(),true);
 assert.deepEqual(f.deliveries,["Resposta normal"]);
 assert.doesNotMatch(JSON.stringify(f.logs),/secret/);
});
test("continuous mode does not send when submission status is uncertain",async()=>{
 const f=fixture({ask:async()=>{throw Object.assign(Error("fixture"),{code:"ai_reply_submission_uncertain"});}});
 assert.equal(await f.run(),true);
 assert.deepEqual(f.deliveries,[]);
});

test("memory read failure allows a stateless reply and tells the model not to invent context",async()=>{
 const f=fixture({begin:(_scope,options)=>{assert.equal(options.allowDegraded,true);return {history:[],degraded:true};},ask:async(_provider,messages)=>{
  assert.equal(messages.length,2);
  assert.match(messages[0].content,/histórico está temporariamente indisponível/);
  return {text:"Me relembra o assunto?"};
 }});
 assert.equal(await f.run(),true);
 assert.deepEqual(f.deliveries,["Me relembra o assunto?"]);
 assert.match(JSON.stringify(f.logs),/history_unavailable/);
});
test("memory write failure does not replace a successful response or leak storage details",async()=>{
 let calls=0;
 const f=fixture({ask:async()=>{calls++;return {text:"Resposta gerada"};},complete:()=>{throw Error("private-path-fixture");}});
 assert.equal(await f.run(),true);
 assert.equal(calls,1);
 assert.deepEqual(f.deliveries,["Resposta gerada"]);
 assert.match(JSON.stringify(f.logs),/history_write_failed/);
 assert.doesNotMatch(JSON.stringify(f.logs),/private-path-fixture/);
});
