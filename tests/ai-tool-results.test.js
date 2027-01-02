"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {commandResult,validateResult}=require("../src/utils/aiToolResult");
const {createTaskLedger,taskSummary,TTL}=require("../src/utils/aiTaskLedger");
const {createPortableAgent}=require("../src/utils/aiPortableAgent");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const chat="123@g.us",sender="333@s.whatsapp.net";
function ctx(text,id="one"){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"result",prefix:"7",text,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}}};}
const steps=[{name:"calculate",arguments:{expression:"2+3*4"}},{name:"roll_dice",arguments:{}},{name:"flip_coin",arguments:{}}];
test("reviewed scalar result boundary rejects arbitrary payloads and unsupported results",()=>{
 assert.deepEqual(commandResult("calc",{ok:true,agentResult:{kind:"number",value:14}},[]),{kind:"number",value:14});
 for(const value of [Infinity,NaN,"14",1e101])assert.equal(validateResult("calculate",{kind:"number",value}),null);
 for(const v of [0,7,1.5,"6"])assert.equal(validateResult("roll_dice",{kind:"die",value:v}),null);
 assert.equal(validateResult("flip_coin",{kind:"coin",value:"private"}),null);
 assert.equal(validateResult("calculate",{kind:"number",value:1,raw:"secret"}),null);
 assert.equal(commandResult("devhost",{ok:true,agentResult:{kind:"number",value:1}},[]),null);
 assert.equal(commandResult("calc",{ok:false,agentResult:{kind:"number",value:1}},[]),null);
 assert.equal(commandResult("sorte",{ok:true,agentResult:{kind:"option_index",value:3}},["A","B"]),null);
});
test("native random utility commands return exactly what was delivered",async()=>{
 for(const [name,kind] of [["dado","die"],["caraoucoroa","coin"],["sorte","option_index"]]){
  const sent=[];const result=await require("../src/commands/member/"+name).execute({args:["A","B"],reply:async text=>sent.push(text)});
  assert.equal(result.ok,true);assert.equal(result.agentResult.kind,kind);assert.equal(sent.length,1);
  const value=result.agentResult.value;
  assert.match(sent[0],new RegExp(kind==="option_index"?["A","B"][value-1]:String(value)));
 }
});
test("Agent summarizes observed results from multi-step execution without extra model calls",async()=>{
 const ledger=createTaskLedger(),calls=[],results={calc:{kind:"number",value:14},dado:{kind:"die",value:5},caraoucoroa:{kind:"coin",value:"coroa"}};
 const registry=createRegistry({loader:new Map(Object.keys(results).map(n=>[n,{category:"member",execute(){}}])),runCommand:async c=>{calls.push(c.command);return {status:"completed",result:results[c.command]};}});
 let plans=0;const agent=createPortableAgent({registry,ledger,plan:async()=>{plans++;return {steps};}});
 const ask=c=>agent({ctx:c,messages:[{role:"user",content:c.text}],provider:"gemini",declarations:registry.list(c),fallback:()=>assert.fail("no fallback")});
 const c=ctx("calcule 2+3*4, jogue um dado e uma moeda");
 const r=await ask(c);assert.match(r.text,/3\/3/);assert.match(r.text,/resultado: 14/);assert.match(r.text,/dado: 5/);assert.match(r.text,/moeda: coroa/);
 assert.equal(r.diagnostic,true);assert.deepEqual(calls,["calc","dado","caraoucoroa"]);assert.equal(plans,1);
 const status=await ask(ctx("status da tarefa","two"));assert.match(status.text,/resultado: 14/);assert.equal(plans,1);assert.equal(calls.length,3);
 assert.match((await ask(c)).text,/dado: 5/);assert.equal(calls.length,3);
});
test("uncertain or invalid results cannot create successful scalar receipts",async()=>{
 const ledger=createTaskLedger(),c=ctx("calcule"),started=ledger.begin(c,steps);
 ledger.step(c,started.task,0,"completed",{kind:"number",value:14});
 ledger.step(c,started.task,1,"unconfirmed",{kind:"die",value:6});
 const state=ledger.latest(c);assert.equal(state.steps[1].result,undefined);assert.equal(state.steps[2].status,"pending");assert.match(taskSummary(state),/resultado: 14/);assert.doesNotMatch(taskSummary(state),/dado: 6/);
 state.steps[0].result.value=99;assert.equal(ledger.latest(c).steps[0].result.value,14);
 assert.equal(ledger.latest({...c,sessionId:"other"}),null);
});
test("scalar results expire with temporary receipt history and never retain raw arguments",()=>{
 let t=0;const ledger=createTaskLedger({now:()=>t}),c=ctx("calcule");
 const task=ledger.begin(c,[{name:"calculate",arguments:{expression:"private fixture"}}]).task;
 ledger.step(c,task,0,"completed",{kind:"number",value:2});
 assert.doesNotMatch(JSON.stringify(ledger.latest(c)),/private fixture/);t+=TTL+1;assert.equal(ledger.latest(c),null);
});

 test("typed external failures retain only known categories in receipts",()=>{
 const {validateFailure,classifyExternalFailure}=require("../src/utils/aiToolResult");
 assert.equal(classifyExternalFailure({code:"ETIMEDOUT",message:"private fixture"}),"timeout");
 assert.equal(classifyExternalFailure({response:{status:429}}),"rate_limit");
 assert.equal(classifyExternalFailure({response:{status:404}}),"not_found");
 assert.equal(validateFailure("private fixture"),null);
 const {createTaskLedger,taskSummary}=require("../src/utils/aiTaskLedger");
 const ledger=createTaskLedger(),c={chat:"123@g.us",sender:"333@s.whatsapp.net",sessionId:"reason-test",message:{key:{id:"a"}}};
 const {task}=ledger.begin(c,[{name:"query_weather",arguments:{city:"test"}}]);
 ledger.step(c,task,0,"handled_error",null,"timeout");
 assert.equal(ledger.latest(c).steps[0].reason,"timeout");
 assert.match(taskSummary(ledger.latest(c)),/tempo limite excedido/);
});

test("runtime and public query observations accept only typed, bounded values",()=>{
 assert.deepEqual(validateResult("query_hosting",{kind:"node_version",value:"v24.24.0"}),{kind:"node_version",value:"v24.24.0"});
 assert.equal(validateResult("query_hosting",{kind:"node_version",value:"v24.24.0 private fixture"}),null);
 assert.deepEqual(commandResult("imdb",{ok:true,agentResult:{kind:"movie_count",value:5}},[]),{kind:"movie_count",value:5});
 assert.equal(validateResult("latest_news",{kind:"headline_count",value:6}),null);
});

test("current task evidence is typed, rejects unknown fields and never accepts upstream instructions",()=>{
 const {validateEvidence,commandEvidence}=require("../src/utils/aiToolResult");
 const valid={temperatureC:25,feelsLikeC:26,humidityPct:70,windKmh:10,minC:20,maxC:28};
 assert.deepEqual(commandEvidence("clima",{ok:true,agentEvidence:valid}),valid);
 assert.equal(validateEvidence("query_weather",{...valid,humidityPct:101}),null);
 assert.equal(validateEvidence("query_weather",{...valid,raw:"private fixture"}),null);
 assert.equal(commandEvidence("clima",{ok:false,agentEvidence:valid}),null);
 assert.deepEqual(validateEvidence("movie_details",{imdbId:"tt0816692",rating:8.7,runtimeMinutes:169,year:2014}),{imdbId:"tt0816692",rating:8.7,runtimeMinutes:169,year:2014});
 assert.equal(validateEvidence("movie_details",{imdbId:"arbitrary",rating:8.7,runtimeMinutes:169,year:2014}),null);
});
