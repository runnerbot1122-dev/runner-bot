"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createTaskLedger}=require("../src/utils/aiTaskLedger");
const {calculate}=require("../src/utils/safeArithmetic");
const {TTL,recoverablePlan}=require("../src/utils/aiTaskRecovery");
const chat="123@g.us",sender="333@s.whatsapp.net";
const dice={name:"roll_dice",arguments:{}},calc={name:"calculate",arguments:{expression:"$1*3"}},ping={name:"bot_ping",arguments:{}};
function ctx(text,id="one"){return {chat,sender,sessionId:"recovery",isGroup:true,isOwner:true,naturalOwnerVerified:true,prefix:"7",text,message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"}}};}
const goal="Jogue um dado, calcule o resultado multiplicado por três e teste o ping";
function fixture({status="completed",missing=false,now=Date.now,steps=[dice,calc,ping]}={}){
 const command={category:"member",execute(){}},calls=[],ledger=createTaskLedger({now}),loader=new Map([["dado",command],["calc",command],["ping",command]]);let plans=0;
 const registry=createRegistry({loader,runCommand:async c=>{
  calls.push(c);
  if(c.command==="dado"){if(status==="completed"&&!missing)loader.delete("calc");return {status,...(missing?{}:{result:{kind:"die",value:4}})};}
  return c.command==="calc"?{status:"completed",result:{kind:"number",value:calculate(c.args[0])}}:{status:"completed"};
 }});
 const agent=createAgent({registry,portableLedger:ledger,portablePlan:async()=>{plans++;return {steps};}});
 return {calls,ledger,loader,restore:()=>loader.set("calc",command),plans:()=>plans,ask:c=>agent({ctx:c,messages:[],provider:"gemini",fallback:async()=>({text:"fallback"})})};
}
test("blocked step resumes from confirmed prefix with original numeric dependency and no model call",async()=>{
 const h=fixture(),first=ctx(goal);
 assert.match((await h.ask(first)).text,/retome a tarefa/);
 assert.deepEqual(h.calls.map(x=>x.command),["dado"]);
 assert.equal(h.ledger.latest(first).steps[1].status,"blocked");
 assert.match((await h.ask(ctx("Retome a tarefa","two"))).text,/Nenhuma operação/);
 h.restore();
 const resumed=ctx("Retome a tarefa","three");
 assert.match((await h.ask(resumed)).text,/3\/3/);
 assert.deepEqual(h.calls.map(x=>[x.command,x.args]),[["dado",[]],["calc",["(4)*3"]],["ping",[]]]);
 assert.equal(h.plans(),1);assert.equal(h.ledger.latest(resumed).steps[1].result.value,12);
 assert.equal(h.ledger.lookup(first).steps[1].status,"blocked");
 await h.ask(resumed);assert.equal(h.calls.length,3);
 assert.match((await h.ask(ctx("Retome a tarefa","four"))).text,/Não há/);
});
test("uncertain or handled native failures are not resumable",async()=>{
 for(const status of ["unconfirmed","handled_error"]){
  const h=fixture({status});
  await h.ask(ctx(goal));h.restore();
  assert.match((await h.ask(ctx("Retome a tarefa","two"))).text,/Não há/);
  assert.equal(h.calls.length,1);
 }
});
test("missing observed value blocks recovery without replaying the source",async()=>{
 const h=fixture({missing:true});
 await h.ask(ctx(goal));
 assert.match((await h.ask(ctx("Retome a tarefa","two"))).text,/Nenhuma operação/);
 assert.equal(h.calls.length,1);
});
test("recovery checkpoint is scope-bound, expires and is cleared with history",async()=>{
 let now=0;const h=fixture({now:()=>now}),first=ctx(goal);
 await h.ask(first);h.restore();
 assert.match((await h.ask({...ctx("Retome a tarefa","two"),sessionId:"other"})).text,/Não há/);
 now=TTL+1;assert.match((await h.ask(ctx("Retome a tarefa","three"))).text,/Não há/);
 await h.ask(ctx(goal,"four"));h.restore();h.ledger.clear(first);
 assert.match((await h.ask(ctx("Retome a tarefa","five"))).text,/Não há/);
 assert.equal(h.calls.length,2);
});
test("only reviewed local arguments qualify for recovery",()=>{
 assert.equal(recoverablePlan([dice,calc,ping]),true);
 for(const steps of [[{name:"make_nickname",arguments:{text:"user"}},ping],[{name:"query_hosting",arguments:{view:"status"}}],[{name:"calculate",arguments:{expression:"$2+1"}},ping],[{name:"calculate",arguments:{expression:"1;process.env"}}],[{name:"bot_ping",arguments:{chat:"other"}}]])assert.equal(recoverablePlan(steps),false);
});
