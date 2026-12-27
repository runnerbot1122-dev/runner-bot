"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPollRouter}=require("../src/utils/gitplogPollRouting");
const {createCapabilityReader}=require("../src/utils/aiMessageCapabilities");
const poll={name:"Q",values:["A","B"],selectableCount:1};
const advanced={...poll,hideVoter:false};
function fixture(env={}){
 const calls=[],bindings=new WeakSet(),ctx={sessionId:"main",chat:"123@s.whatsapp.net",sender:"123@s.whatsapp.net",isOwner:true,isGroup:false,message:{key:{id:"fixture",remoteJid:"123@s.whatsapp.net",fromMe:false}},sock:{sendMessage(...a){calls.push(["officialSend",...a]);}}};
 const registry={has:s=>!!s&&bindings.has(s),verifyFor:async(c,p)=>{calls.push(["gitplogVerify",c,p]);return {supported:true};},prepare:async(c,p)=>()=>calls.push(["gitplogSend",c,p]),capabilitiesFor:async()=>{calls.push(["gitplogCapabilities"]);return {delivery:"not_tested"};}};
 const canary={verifyConsolePoll:async(c,p)=>{calls.push(["canaryVerify",c,p]);return {supported:true};},prepareConsoleDelivery:async(c,p)=>()=>calls.push(["canarySend",c,p])};
 const router=createPollRouter({env,getRegistry:()=>registry,getCanary:()=>canary,verifyOfficial:async p=>{calls.push(["officialVerify",p]);return {supported:true};}});
 const read=createCapabilityReader({env,getRegistry:()=>registry,probe:async()=>{calls.push(["officialCapabilities"]);return {delivery:"not_tested"};}});
 return {ctx,router,read,calls,bind:()=>bindings.add(ctx.sock),env};
}
test("explicit candidate mode without a binding cannot access official poll or capability paths",async()=>{
 for(const env of [{RUNNER_SDK:"gitplog"},{RUNNER_SDK:"invalid"},{}]){
  const f=fixture(env);if(!env.RUNNER_SDK)f.ctx.sessionId="gitplog-candidate";
  for(const p of [poll,advanced]){
   assert.deepEqual(await f.router.verify(p,{ctx:f.ctx}),{supported:false});
   await assert.rejects(f.router.prepare(f.ctx,p),/gitplog_poll_unavailable/);
  }
  await assert.rejects(f.read(f.ctx),/gitplog_capabilities_unavailable/);
  assert.deepEqual(f.calls,[]);
 }
});
test("bound Gitplog always uses native provider without historical canary",async()=>{
 const f=fixture({RUNNER_SDK:"gitplog"});f.ctx.sessionId="gitplog-candidate";f.bind();
 for(const p of [poll,advanced]){
  assert.equal((await f.router.verify(p,{ctx:f.ctx})).supported,true);
  const submit=await f.router.prepare(f.ctx,p);await submit();
 }
 await f.read(f.ctx);
 assert.deepEqual(f.calls.map(x=>x[0]),["gitplogVerify","gitplogSend","gitplogVerify","gitplogSend","gitplogCapabilities"]);
});
test("official basic and canary paths retain their existing provider semantics",async()=>{
 const f=fixture();
 await f.router.verify(poll,{ctx:f.ctx});await (await f.router.prepare(f.ctx,poll))();
 await f.router.verify(advanced,{ctx:f.ctx});await (await f.router.prepare(f.ctx,advanced))();
 await f.read(f.ctx);
 assert.deepEqual(f.calls.map(x=>x[0]),["officialVerify","officialSend","canaryVerify","canarySend","officialCapabilities"]);
});
test("a prepared official poll is revoked when provider or destination changes",async()=>{
 for(const change of ["mode","binding","chat","socket"]){
  const f=fixture();
  const submit=await f.router.prepare(f.ctx,poll);
  if(change==="mode")f.env.RUNNER_SDK="gitplog";
  if(change==="binding")f.bind();
  if(change==="chat")f.ctx.chat="456@s.whatsapp.net";
  if(change==="socket")f.ctx.sock={sendMessage(){throw Error("wrong socket");}};
  assert.throws(submit,/poll_provider_changed/);
  assert.deepEqual(f.calls,[]);
 }
});
