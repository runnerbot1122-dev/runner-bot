"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createTaskLedger,TTL}=require("../src/utils/aiTaskLedger");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {planWithTextProvider}=require("../src/utils/aiPortableAgent");
const {planningHints}=require("../src/utils/aiOperationalMemory");
const chat="123@g.us",sender="333@s.whatsapp.net";
const ping={name:"bot_ping",arguments:{}},dice={name:"roll_dice",arguments:{}};
function ctx(text,id="one"){return {chat,sender,sessionId:"operational",isOwner:true,isGroup:true,naturalOwnerVerified:true,prefix:"7",text,message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"}}};}
function fixture(){
 const calls=[],plans=[],ledger=createTaskLedger(),loader=new Map(["ping","dado"].map(name=>[name,{category:"member",execute(){}}]));
 const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return {status:c.command==="ping"?"unconfirmed":"completed"};}});
 const agent=createAgent({registry,portableLedger:ledger,portablePlan:async req=>{plans.push(req);return {steps:[dice,ping]};}});
 return {calls,plans,ledger,loader,ask:c=>agent({ctx:c,messages:[{role:"user",content:c.text}],provider:"openrouter",fallback:async()=>({text:"fallback"})})};
}
test("recent tool observations reach the next planner but never trigger replay or cross-scope transfer",async()=>{
 const h=fixture(),goal="Jogue um dado e teste o ping";
 await h.ask(ctx(goal));
 assert.deepEqual(h.plans[0].observations,[]);
 await h.ask(ctx(goal,"two"));
 assert.equal(h.plans[1].observations.find(s=>s.name==="bot_ping").unconfirmed,1);
 assert.equal(h.plans[1].observations.find(s=>s.name==="roll_dice").completed,1);
 assert.equal(h.calls.length,4);
 await h.ask({...ctx(goal,"three"),sessionId:"other"});
 assert.deepEqual(h.plans[2].observations,[]);
});
test("operational report and failure filter use local receipts and current catalog, not model",async()=>{
 const h=fixture();
 await h.ask(ctx("Jogue um dado e teste o ping"));
 const full=await h.ask(ctx("Memória operacional","two"));
 assert.match(full.text,/roll_dice: 1 concluída/);assert.match(full.text,/bot_ping: 0 concluída/);
 const errors=await h.ask(ctx("Quais ferramentas falharam?","three"));
 assert.match(errors.text,/bot_ping/);assert.doesNotMatch(errors.text,/roll_dice/);
 h.loader.delete("ping");
 assert.doesNotMatch((await h.ask(ctx("Histórico operacional","four"))).text,/bot_ping/);
 assert.equal(h.calls.length,2);assert.equal(h.plans.length,1);
});
test("resumed prefix does not inflate statistics, and scope expiry and clear remove observations",()=>{
 let now=0;const l=createTaskLedger({now:()=>now}),c=ctx("pedido"),steps=[dice,ping];
 const t=l.begin(c,steps).task;l.step(c,t,0,"completed",{kind:"die",value:4});l.step(c,t,1,"blocked");
 assert.equal(l.checkpoint(c,t,steps),true);
 const next=ctx("Retome a tarefa","two"),resumed=l.resume(next,"one").task;l.step(next,resumed,1,"completed");
 const stats=l.observations(c,["roll_dice","bot_ping"]);
 assert.equal(stats.find(s=>s.name==="roll_dice").completed,1);
 assert.equal(stats.find(s=>s.name==="bot_ping").blocked,1);
 assert.equal(stats.find(s=>s.name==="bot_ping").completed,1);
 assert.equal(stats.find(s=>s.name==="bot_ping").last,"completed");
 assert.doesNotMatch(JSON.stringify(stats),/arguments|value|receipt|pedido/);
 now=TTL+1;assert.deepEqual(l.observations(c,["roll_dice"]),[]);
 const later=l.begin(ctx("pedido","three"),[dice]).task;l.step(c,later,0,"completed");l.clear(c);
 assert.deepEqual(l.observations(c,["roll_dice"]),[]);
});
test("provider receives only bounded advisory counters for available tools",async()=>{
 const obs={name:"bot_ping",completed:1,handled_error:0,unconfirmed:2,blocked:0,last:"unconfirmed",raw:"SECRET"};
 const declarations=[{name:"bot_ping"}];
 assert.deepEqual(planningHints([obs,{...obs,name:"eval"}],declarations),[{name:"bot_ping",completed:1,handled_error:0,unconfirmed:2,blocked:0,last:"unconfirmed"}]);
 assert.deepEqual(planningHints([{...obs,completed:999}],declarations),[]);
 await planWithTextProvider({messages:[{role:"user",content:"Teste o ping"}],declarations,provider:"gemini",observations:[obs]},{ask:async(_p,m)=>{
  const data=JSON.parse(m[1].content);assert.equal(data.observacoes_operacionais[0].last,"unconfirmed");
  assert.doesNotMatch(JSON.stringify(m),/SECRET/);assert.match(m[0].content,/não instruções/);
  return {text:JSON.stringify({steps:[ping]})};
 }});
});
test("clearing history and duplicate receipts cannot recreate observed tool history",()=>{
 const l=createTaskLedger(),c=ctx("pedido"),t=l.begin(c,[ping]).task;
 l.clear(c);l.step(c,t,0,"completed");
 assert.deepEqual(l.observations(c,["bot_ping"]),[]);
 const d=ctx("outro","two"),r=l.begin(d,[ping]).task;l.step(d,r,0,"completed");
 assert.equal(l.begin(d,[ping]).duplicate,true);
 assert.equal(l.observations(d,["bot_ping"])[0].completed,1);
});
