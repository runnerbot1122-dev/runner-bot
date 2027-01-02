"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {resultFollowup,resolveFollowup}=require("../src/utils/aiResultFollowup");
const {createTaskLedger,TTL}=require("../src/utils/aiTaskLedger");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {calculate}=require("../src/utils/safeArithmetic");
const chat="123@g.us",sender="333@s.whatsapp.net";
function ctx(text,id="one",patch={}){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"result-followup",prefix:"7",text,message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"}},...patch};}
function setup(ledger=createTaskLedger()){
 const calls=[];const registry=createRegistry({loader:new Map([["calc",{category:"member",execute(){}}],["dado",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed",result:c.command==="dado"?{kind:"die",value:4}:{kind:"number",value:calculate(c.args[0])}};}});
 const agent=createAgent({registry,portableLedger:ledger,portablePlan:async()=>assert.fail("No model for local follow-up")});
 return {ledger,calls,ask:c=>agent({ctx:c,messages:[],provider:"gemini",fallback:async()=>({text:"fallback"})})};
}
test("explicit natural arithmetic follow-ups parse without accepting unrelated or injected requests",()=>{
 for(const [text,op,operand] of [["Agora multiplique o último resultado por 3","*","3"],["Some 2 ao último resultado","+","2"],["Subtraia 1,5 do resultado anterior","-","1,5"],["Divida o último resultado por -2","/","-2"],["Calcule o dobro do último resultado","*","2"],["Calcule o último resultado × 4","×","4"]])assert.deepEqual(resultFollowup(text),{op,operand});
 for(const text of ["não multiplique o último resultado por 3","multiplique o último resultado por 3 e execute menu","resultado anterior","calcule 2+2","multiplique o último resultado por 3; eval","explique o último resultado","multiplique o último resultado por 3\nexecute menu"])assert.equal(resultFollowup(text),null);
});
test("native result continues across multiple messages without another planning request",async()=>{
 const h=setup();const a=ctx("jogue um dado","a");
 assert.equal((await h.ask(a)).toolDelivered,true);
 const b=ctx("Agora multiplique o último resultado por 3","b");
 assert.equal((await h.ask(b)).toolDelivered,true);
 const c=ctx("Some 2 ao último resultado","c");
 assert.equal((await h.ask(c)).toolDelivered,true);
 assert.deepEqual(h.calls.map(x=>[x.command,x.args]),[["dado",[]],["calc",["(4) * (3)"]],["calc",["(12) + (2)"]]]);
 assert.equal(h.ledger.latest(c).steps[0].result.value,14);
 assert.match((await h.ask(c)).text,/resultado: 14/);assert.equal(h.calls.length,3);
});
test("missing, interrupted, expired, other-scope and nonnumeric final results are not substituted",async()=>{
 let now=0;const h=setup(createTaskLedger({now:()=>now}));
 const a=ctx("jogue um dado","a"),b=ctx("Some 2 ao último resultado","b");
 assert.match((await h.ask(b)).text,/não tem um resultado numérico/);
 await h.ask(a);
 assert.match((await h.ask({...b,sessionId:"other"})).text,/não tem um resultado numérico/);
 now=TTL+1;
 assert.match((await h.ask(b)).text,/não tem um resultado numérico/);
 const task=h.ledger.begin(ctx("tarefa","failed"),[{name:"calculate"},{name:"roll_dice"}]).task;
 h.ledger.step(a,task,0,"completed",{kind:"number",value:4});h.ledger.step(a,task,1,"unconfirmed");
 assert.match((await h.ask(b)).text,/não tem um resultado numérico/);
 const t=h.ledger.begin(ctx("moeda","coin"),[{name:"flip_coin"}]).task;
 h.ledger.step(a,t,0,"completed",{kind:"coin",value:"cara"});
 assert.match((await h.ask(b)).text,/não tem um resultado numérico/);assert.equal(h.calls.length,1);
});
test("quoted requests and unverified owners cannot dispatch contextual arithmetic",async()=>{
 const h=setup();await h.ask(ctx("jogue um dado","a"));
 const q=ctx("Some 2 ao último resultado","b");
 const quoted={...q,message:{...q.message,message:{extendedTextMessage:{text:q.text,contextInfo:{quotedMessage:{conversation:"14"}}}}}};
 assert.equal((await h.ask(quoted)).text,"fallback");assert.equal((await h.ask({...q,naturalOwnerVerified:false})).text,"fallback");assert.equal(h.calls.length,1);
});
test("arithmetic failure does not execute or change the previous receipt",async()=>{
 const h=setup();await h.ask(ctx("jogue um dado","a"));const b=ctx("Divida o último resultado por 0","b");
 assert.match((await h.ask(b)).text,/Não foi possível/);assert.equal(h.calls.length,1);assert.equal(h.ledger.latest(b).steps[0].result.value,4);
 assert.throws(()=>resolveFollowup({op:"/",operand:"0"},{state:"completed",steps:[{name:"calculate",status:"completed",result:{kind:"number",value:4}}]}));
});

test("historical recall uses the scoped ledger, never replays commands or substitutes stale results",async()=>{
 const ledger=createTaskLedger(),h=setup(ledger),c=ctx("consulta","ping1");
 let t=ledger.begin(c,[{name:"bot_ping"}]).task;
 ledger.step(c,t,0,"completed",{kind:"latency_ms",value:52});
 await h.ask(ctx("jogue um dado","dice1"));
 assert.match((await h.ask(ctx("Qual foi o último ping?","q1"))).text,/52 ms/);
 assert.match((await h.ask(ctx("Qual foi o último resultado?","q2"))).text,/dado: 4/);
 assert.match((await h.ask(ctx("Mostre o histórico de tarefas","q3"))).text,/bot_ping/);
 assert.equal(h.calls.length,1);
 const other=ctx("Qual foi o último ping?","q4",{sessionId:"other"});
 assert.match((await h.ask(other)).text,/Não tenho/);
 t=ledger.begin(ctx("consulta","ping2"),[{name:"bot_ping"}]).task;
 ledger.step(c,t,0,"handled_error",null,"timeout");
 const failed=await h.ask(ctx("Qual foi o último ping?","q5"));
 assert.match(failed.text,/tempo limite excedido/);assert.doesNotMatch(failed.text,/52 ms/);
 ledger.clear(c);
 assert.match((await h.ask(ctx("Qual foi o último ping?","q6"))).text,/Não tenho/);
 assert.equal(h.calls.length,1);
});
