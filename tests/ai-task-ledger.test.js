"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createTaskLedger,taskSummary,TTL}=require("../src/utils/aiTaskLedger");
const {createPortableAgent}=require("../src/utils/aiPortableAgent");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
function ctx(text,id="one",patch={}){
 const chat="123@g.us",sender="333@s.whatsapp.net";
 return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"test",prefix:"7",text,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}},...patch};
}
const steps=[{name:"show_menu",arguments:{}},{name:"bot_ping",arguments:{}}];
function fixture({runner=async()=>({status:"completed"}),ledger=createTaskLedger()}={}){
 const calls=[];let plans=0;
 const registry=createRegistry({loader:new Map([["menu",{category:"menu",execute(){}}],["ping",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return runner(c);}});
 const agent=createPortableAgent({registry,ledger,plan:async()=>{plans++;return {steps};}});
 return {calls,plans:()=>plans,ask:c=>agent({ctx:c,messages:[{role:"user",content:c.text}],provider:"gemini",declarations:registry.list(c),fallback:async()=>({text:"fallback"})})};
}
test("task status reads observed receipts locally without dispatch or provider request",async()=>{
 const f=fixture();
 await f.ask(ctx("quero abrir o menu e testar o ping"));
 const status=await f.ask(ctx("status da tarefa","two"));
 assert.match(status.text,/Tarefa concluída: 2\/2/);
 assert.match(status.text,/show_menu — concluída/);
 assert.equal(f.calls.length,2);assert.equal(f.plans(),1);
});
test("duplicate message cannot replay native operations; interrupted task shows pending work",async()=>{
 const f=fixture({runner:async c=>({status:c.command==="ping"?"unconfirmed":"completed"})});
 const c=ctx("quero abrir o menu e testar o ping");
 await f.ask(c);
 assert.match((await f.ask(c)).text,/Tarefa interrompida: 1\/2/);
 assert.equal(f.calls.length,2);assert.equal(f.plans(),1);
 const s=await f.ask(ctx("status da tarefa","two"));
 assert.match(s.text,/bot_ping — não confirmada/);
});
test("task records expire and isolate accounts, contain no arguments, and can be cleared",()=>{
 let t=0;const ledger=createTaskLedger({now:()=>t});
 const c=ctx("quero abrir menu");const started=ledger.begin(c,[{name:"show_menu",arguments:{private:"secret"}}]);
 ledger.step(c,started.task,0,"completed");
 assert.ok(!JSON.stringify(ledger.latest(c)).includes("secret"));
 assert.equal(ledger.latest({...c,sessionId:"different"}),null);
 t=TTL+1;assert.equal(ledger.latest(c),null);
 const next=ledger.begin(c,steps);ledger.step(c,next.task,0,"handled_error");
 assert.match(taskSummary(ledger.latest(c)),/bot_ping — pendente/);
 ledger.clear(c);assert.equal(ledger.latest(c),null);
});
test("status during active task shows confirmed and pending stages without launching another task",async()=>{
 let release,started;const ready=new Promise(r=>started=r),wait=new Promise(r=>release=r);
 const f=fixture({runner:async c=>{if(c.command==="ping"){started();await wait;}return {status:"completed"};}});
 const run=f.ask(ctx("quero abrir o menu e testar o ping"));await ready;
 try{const status=await f.ask(ctx("status da tarefa","two"));assert.match(status.text,/Tarefa em andamento: 1\/2/);assert.match(status.text,/bot_ping — pendente/);}finally{release();await run;}
 assert.equal(f.plans(),1);
});

test("clearing task history while a task is running does not interrupt the native operation or recreate visible history",()=>{
 const ledger=createTaskLedger(),c=ctx("quero abrir menu"),started=ledger.begin(c,steps);
 ledger.step(c,started.task,0,"completed");
 ledger.clear(c);assert.equal(ledger.latest(c),null);
 assert.equal(ledger.begin(c,steps).duplicate,true);
 ledger.step(c,started.task,1,"completed");
 assert.equal(ledger.latest(c),null);
});
