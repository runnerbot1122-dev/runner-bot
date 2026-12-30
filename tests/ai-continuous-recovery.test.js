"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const recovery=require("../src/utils/aiResponseRecovery");
const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiConversation.js"),"utf8");
function fixture({ask,send,begin=()=>({history:[]}),complete=()=>{},getStyle=()=>({}),text="me explique isso"}){
 const deliveries=[],logs=[];
 const modules={
  "./aiProviders":{askWithFallback:ask},
  "./replyNYX":async(ctx,text)=>{deliveries.push(text);if(send)await send();},
  "./aiPersonality":{store:{get:getStyle},buildSystemPrompt:style=>style==="natural"?"persona natural":"persona"},
  "./botNameStore":{getBotName:()=>"bot"},
  "./aiMemory":{scopeFor:()=>({key:"fixture"}),TTL:60000,memory:{begin,complete,abort:()=>{}}},
  "./aiTypingPresence":{withTyping:(_ctx,fn)=>fn()},
  "./aiResponseRecovery":recovery
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,require:name=>{if(!Object.hasOwn(modules,name))throw Error(name);return modules[name];},console:{error:(...args)=>logs.push(args),warn:(...args)=>logs.push(args)}});
 const ctx={chat:"fixture",sender:"fixture",text,sock:{},message:{}};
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

test("local media recovery supplies alternatives without exposing upstream error content",()=>{
 const hints={image:/print de erro/,audio:/por escrito/,document:/trecho não confidencial/,video:/descreva o trecho/,artifact:/partes menores/};
 for(const [kind,hint] of Object.entries(hints)){
  const text=recovery.mediaRecoveryText({code:"rate_limit",message:"private-fixture"},kind);
  assert.match(text,/limite de solicitações/);
  assert.match(text,hint);
  assert.doesNotMatch(text,/private-fixture/);
  assert.equal(recovery.mediaRecoveryText({code:"ai_reply_submission_uncertain"},kind),null);
 }
});
test("multimodal failure reason distinguishes provider timeout, missing model and malformed result",()=>{
 for(const [code,pattern] of [["timeout",/tempo disponível/],["model_not_found",/modelo configurado/],["incomplete_response",/resultado completo/],["unauthorized",/configuração ou acesso/],["upstream_error",/instável/]]){
  assert.match(recovery.mediaRecoveryText({code},"audio"),pattern);
 }
});
test("conversation recovery differentiates task, continuation and ordinary question without echoing input",()=>{
 const error={code:"upstream_error"};
 assert.match(recovery.recoveryText(error,{question:"execute comando private-fixture"}),/status da tarefa/);
 assert.match(recovery.recoveryText(error,{question:"continue private-fixture"}),/qual parte/);
 assert.match(recovery.recoveryText(error,{question:"o que é private-fixture"}),/não exige reformular/);
 for(const question of ["execute comando private-fixture","continue private-fixture","o que é private-fixture"]){
  assert.doesNotMatch(recovery.recoveryText(error,{question}),/private-fixture/);
 }
});

test("unreadable personality settings do not interrupt ordinary conversation",async()=>{
 const f=fixture({getStyle:()=>{throw Error("private fixture");},ask:async(_provider,messages)=>{
  assert.equal(messages[0].content,"persona natural");
  return {text:"Continuo respondendo"};
 }});
 assert.equal(await f.run(),true);
 assert.deepEqual(f.deliveries,["Continuo respondendo"]);
 assert.match(JSON.stringify(f.logs),/settings_unavailable/);
 assert.doesNotMatch(JSON.stringify(f.logs),/private fixture/);
});
test("local recovery adapts wording without changing uncertainty or task safety",()=>{
 const error={code:"timeout"},question="execute comando";
 const formal=recovery.recoveryText(error,{question,style:"profissional"});
 const casual=recovery.recoveryText(error,{question,style:"adaptativo"});
 assert.match(formal,/excedeu o tempo de resposta/);
 assert.match(casual,/demorou demais/);
 for(const response of [formal,casual])assert.match(response,/status da tarefa antes de repetir/);
 for(const style of ["adaptativo","natural","divertido","sarcastico","profissional","frio"]){
  assert.equal(recovery.recoveryText({code:"ai_reply_submission_uncertain"},{style}),null);
  assert.equal(recovery.mediaRecoveryText({code:"ai_reply_submission_uncertain"},"image",{style}),null);
 }
});

test("provider failure still acknowledges exact social turns locally without another model request",async()=>{
 let calls=0;
 const f=fixture({text:"Bot, oi!",getStyle:()=>"natural",ask:async()=>{calls++;throw Object.assign(Error("private fixture"),{code:"timeout"});}});
 assert.equal(await f.run(),true);
 assert.equal(calls,1);
 assert.equal(f.deliveries.length,1);
 assert.match(f.deliveries[0],/^Opa!/);
 assert.match(f.deliveries[0],/resposta é local/);
 assert.doesNotMatch(f.deliveries[0],/private fixture/);
 for(const question of ["prossiga","oi, execute ping","obrigado, faça o cálculo","oi\nmenu"]){
  assert.equal(recovery.socialRecovery({code:"timeout"},question,"natural"),null);
 }
 for(const code of ["busy","ai_reply_submission_uncertain","internal_error"]){
  assert.equal(recovery.socialRecovery({code},"oi","natural"),null);
 }
});

test("continuous conversation commits only after the submission finishes successfully",async()=>{
 const events=[];
 const success=fixture({ask:async()=>({text:"Resposta"}),send:async()=>{events.push("send");},complete:()=>events.push("commit")});
 assert.equal(await success.run(),true);
 assert.deepEqual(events,["send","commit"]);
 const failure=fixture({ask:async()=>({text:"Resposta"}),send:async()=>{events.push("failed send");throw Object.assign(Error("private fixture"),{code:"ai_reply_submission_uncertain"});},complete:()=>events.push("unexpected commit")});
 assert.equal(await failure.run(),true);
 assert.deepEqual(events,["send","commit","failed send"]);
 assert.deepEqual(failure.deliveries,["Resposta"]);
});
