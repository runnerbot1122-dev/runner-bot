"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPortableAgent}=require("../src/utils/aiPortableAgent");
const {createTaskLedger}=require("../src/utils/aiTaskLedger");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {calculate,validateSyntax}=require("../src/utils/safeArithmetic");
const {dependencySpec,resolveDependency}=require("../src/utils/aiPlanDependencies");
const chat="123@g.us",sender="333@s.whatsapp.net";
const die={name:"roll_dice",arguments:{}};
const calc=expression=>({name:"calculate",arguments:{expression}});
function ctx(text,id="one"){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"dependency",prefix:"7",text,message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"}}};}
function harness(steps,dieResult={status:"completed",result:{kind:"die",value:4}}){
 const calls=[],ledger=createTaskLedger();let plans=0;
 const registry=createRegistry({loader:new Map(["dado","calc","menu"].map(n=>[n,{category:n==="menu"?"menu":"member",execute(){}}])),runCommand:async c=>{calls.push({command:c.command,args:c.args});return c.command==="dado"?dieResult:{status:"completed",result:{kind:"number",value:calculate(c.args[0])}};}});
 const agent=createPortableAgent({registry,ledger,plan:async()=>{plans++;return {steps};}});
 return {calls,ledger,plans:()=>plans,ask:c=>agent({ctx:c,messages:[],provider:"gemini",declarations:registry.list(c),fallback:()=>assert.fail("no fallback")})};
}
const request="Jogue um dado, multiplique o resultado por 3 e some 2 ao resultado.";
test("dependent arithmetic uses observed previous values and no second model request",async()=>{
 const h=harness([die,calc("$1*3"),calc("$2+2")]),c=ctx(request);
 const r=await h.ask(c);
 assert.match(r.text,/3\/3/);assert.match(r.text,/resultado: 14/);
 assert.deepEqual(h.calls,[{command:"dado",args:[]},{command:"calc",args:["(4)*3"]},{command:"calc",args:["(12)+2"]}]);assert.equal(h.plans(),1);
 await h.ask(c);assert.equal(h.calls.length,3);
});
test("forward, self, unsupported and injected references fail before any operation",async()=>{
 for(const steps of [[die,calc("$2+2")],[die,calc("$3+2"),calc("2")],[{name:"show_menu",arguments:{}},calc("$1+2")],[die,calc("$1;process.exit()")],[die,calc("$10+1")],[die,{name:"calculate",arguments:{expression:"$1+1",chat:"other"}}]]){
  const h=harness(steps);
  assert.match((await h.ask(ctx(request))).text,/Nenhuma operação/);assert.equal(h.calls.length,0);
 }
 const h=harness([die,calc("$1+1")]);assert.match((await h.ask(ctx("Jogue um dado e calcule 2+2"))).text,/Nenhuma operação/);assert.equal(h.calls.length,0);
});
test("missing observed result blocks dependent step without sending a second command",async()=>{
 const h=harness([die,calc("$1+2"),calc("9")],{status:"completed"}),c=ctx(request);
 const r=await h.ask(c);assert.match(r.text,/1\/3/);assert.match(r.text,/não foi executada/);assert.equal(h.calls.length,1);
 const s=h.ledger.latest(c);assert.equal(s.steps[1].status,"blocked");assert.equal(s.steps[2].status,"pending");
});
test("uncertain producer stops plan; runtime arithmetic failure is blocked not replayed",async()=>{
 const h=harness([die,calc("$1+2")],{status:"unconfirmed"}),c=ctx(request);
 await h.ask(c);assert.equal(h.calls.length,1);assert.equal(h.ledger.latest(c).steps[1].status,"pending");
 const zero=harness([die,calc("1/($1-4)")]);await zero.ask(c);assert.equal(zero.calls.length,1);assert.equal(zero.ledger.latest(c).steps[1].status,"blocked");
});
test("syntax validation is distinct from runtime arithmetic and numeric substitution stays atomic",()=>{
 assert.equal(validateSyntax("1/(1-1)"),true);assert.throws(()=>calculate("1/(1-1)"));
 assert.throws(()=>validateSyntax("1+"));assert.throws(()=>validateSyntax("1**2"));
 const steps=[calc("1/100000000"),calc("$1*2")];
 const spec=dependencySpec(steps[1],steps,1);
 const resolved=resolveDependency(spec,[{name:"calculate",status:"completed",result:{kind:"number",value:1e-8}}],steps);
 assert.equal(calculate(resolved.arguments.expression),2e-8);
});
