"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const recovery=require("../src/utils/aiResponseRecovery");
const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiConversation.js"),"utf8");
function fixture({ask,send}){
 const deliveries=[],logs=[];
 const modules={
  "./aiProviders":{askWithFallback:ask},
  "./replyNYX":async(ctx,text)=>{deliveries.push(text);if(send)await send();},
  "./aiPersonality":{store:{get:()=>({})},buildSystemPrompt:()=>"persona"},
  "./botNameStore":{getBotName:()=>"bot"},
  "./aiMemory":{scopeFor:()=>({key:"fixture"}),TTL:60000,memory:{begin:()=>({history:[]}),complete:()=>{},abort:()=>{}}},
  "./aiTypingPresence":{withTyping:(_ctx,fn)=>fn()},
  "./aiResponseRecovery":recovery
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,require:name=>{if(!Object.hasOwn(modules,name))throw Error(name);return modules[name];},console:{error:(...args)=>logs.push(args)}});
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
