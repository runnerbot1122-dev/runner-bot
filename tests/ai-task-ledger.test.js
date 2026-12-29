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

test("execution review distinguishes local outcomes from delivery and never repeats operations",async()=>{
 const {createAgent}=require("../src/utils/aiFunctionCalling");
 const ledger=createTaskLedger(),c=ctx("pedido");
 const plan=[{name:"roll_dice",arguments:{}},{name:"show_menu",arguments:{}},{name:"bot_ping",arguments:{}},{name:"show_ai_menu",arguments:{}}];
 const task=ledger.begin(c,plan).task;
 ledger.step(c,task,0,"completed",{kind:"die",value:4});
 ledger.step(c,task,1,"completed");
 ledger.step(c,task,2,"unconfirmed");
 const registry={list:()=>[],execute:()=>assert.fail("no dispatch")};
 const agent=createAgent({registry,portableLedger:ledger,portablePlan:()=>assert.fail("no planning")});
 const ask=c=>agent({ctx:c,messages:[],provider:"gemini",fallback:async()=>({text:"fallback"})});
 const review=await ask(ctx("Verifique a última tarefa","review"));
 assert.equal(review.diagnostic,true);
 assert.match(review.text,/resultado local registrado \(dado: 4\)/);
 assert.match(review.text,/show_menu: conclusão registrada pelo executor/);
 assert.match(review.text,/bot_ping: execução não confirmada/);
 assert.match(review.text,/show_ai_menu: ainda não confirmada/);
 assert.match(review.text,/Conclusões registradas: 2\/4/);
 assert.match(review.text,/não comprovam recebimento/);
 assert.match((await ask(ctx("status da tarefa","status"))).text,/2\/4/);
 assert.match((await ask(ctx("Revise a última tarefa","other",{sessionId:"other"}))).text,/Não tenho registros recentes/);
 assert.equal((await ask(ctx("Revise a última tarefa","unverified",{naturalOwnerVerified:false}))).text,"fallback");
 assert.equal(ledger.latest(c).steps[2].status,"unconfirmed");
});
test("review never labels invalid scalar data as observed evidence",()=>{
 const {reviewTask,reviewIntent}=require("../src/utils/aiExecutionReview");
 const text=reviewTask({steps:[{name:"roll_dice",status:"completed",result:{kind:"die",value:99}},{name:"bot_ping",status:"handled_error",result:{kind:"number",value:123}}]});
 assert.match(text,/Resultados locais validados pelo formato: 0/);
 assert.doesNotMatch(text,/99|123/);
 assert.equal(reviewIntent("não revise a última tarefa"),false);
 assert.equal(reviewIntent("exemplo: verifique a última tarefa"),false);
});

test("addressed status and evidence review preserve original trusted message and scoped local receipts",async()=>{
 const {createAgent}=require("../src/utils/aiFunctionCalling");
 const {isTaskStatus}=require("../src/utils/aiTaskLedger");
 const {reviewIntent}=require("../src/utils/aiExecutionReview");
 const ledger=createTaskLedger(),c=ctx("pedido");
 const task=ledger.begin(c,[{name:"roll_dice",arguments:{}}]).task;
 ledger.step(c,task,0,"completed",{kind:"die",value:5});
 const registry={list:()=>[],execute:()=>assert.fail("read only")};
 const agent=createAgent({registry,botName:()=>"Bot Alpha",portableLedger:ledger,portablePlan:()=>assert.fail("no planner")});
 const ask=c=>agent({ctx:c,messages:[],provider:"gemini",fallback:async()=>({text:"fallback"})});
 const review=ctx("Ei Bot Alpha, verifique a última tarefa!","review");
 assert.match((await ask(review)).text,/dado: 5/);
 assert.equal(review.text,review.message.message.conversation);
 assert.match((await ask(ctx("Bot Alpha, como ficou a última tarefa?","status"))).text,/1\/1/);
 assert.match((await ask(ctx("Bot Alpha, status da tarefa","other",{sessionId:"other"}))).text,/Ainda não tenho uma tarefa recente/);
 assert.equal((await ask({...review,naturalOwnerVerified:false})).text,"fallback");
 for(const text of ["Outro Bot, status da tarefa","Bot Alphax, status da tarefa","Bot Alpha, não revise a última tarefa","exemplo: Bot Alpha, status da tarefa","Bot Alpha, status da tarefa\nexecute ping"]){
  assert.equal(isTaskStatus(text,"Bot Alpha"),false,text);
  assert.equal(reviewIntent(text,"Bot Alpha"),false,text);
 }
});
