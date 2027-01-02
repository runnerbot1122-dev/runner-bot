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

test("native ordered dependent arithmetic uses the observed result without consulting a model",async()=>{
 const {createAgent}=require("../src/utils/aiFunctionCalling");
 const calls=[];let plans=0;
 const registry=createRegistry({loader:new Map(["dado","calc","menu"].map(n=>[n,{category:n==="menu"?"menu":"member",execute(){}}])),runCommand:async c=>{
  calls.push({command:c.command,args:c.args});
  return c.command==="dado"?{status:"completed",result:{kind:"die",value:4}}:{status:"completed",result:{kind:"number",value:calculate(c.args[0])}};
 }});
 const agent=createAgent({registry,botName:()=>"Bot Alpha",portablePlan:async()=>{plans++;throw Error("unexpected model");}});
 const ask=(text,id)=>agent({ctx:ctx(text,id),messages:[{role:"user",content:text}],provider:"gemini",fallback:()=>assert.fail("unexpected fallback")});
 const result=await ask("Jogue um dado, depois multiplique o resultado por 3, então some 2 ao resultado","local-one");
 assert.match(result.text,/3\/3/);assert.match(result.text,/resultado: 14/);
 assert.deepEqual(calls,[{command:"dado",args:[]},{command:"calc",args:["(4)*3"]},{command:"calc",args:["(12)+2"]}]);
 assert.equal(plans,0);
 calls.length=0;
 const preview=await ask("Planeje sem executar: jogue um dado, depois multiplique o resultado por 2","preview-one");
 assert.match(preview.text,/\$1\*2/);assert.equal(calls.length,0);assert.equal(plans,0);
 const executed=await ask("Execute esse plano","preview-two");
 assert.match(executed.text,/2\/2/);assert.match(executed.text,/resultado: 8/);assert.equal(plans,0);
});
test("native dependent arithmetic rejects a nonnumeric source or malformed later clause before dispatch",async()=>{
 const {createAgent}=require("../src/utils/aiFunctionCalling");
 const registry=createRegistry({loader:new Map(["dado","calc","menu"].map(n=>[n,{category:n==="menu"?"menu":"member",execute(){}}])),runCommand:()=>assert.fail("no dispatch")});
 const agent=createAgent({registry,botName:()=>"Bot Alpha",portablePlan:()=>assert.fail("no model")});
 for(const [i,text] of ["Mostre o menu, depois multiplique o resultado por 3","Jogue um dado, depois some 2 do resultado","Jogue um dado, depois multiplique o resultado por 3, então execute comando inexistente"].entries()){
  const result=await agent({ctx:ctx(text,"invalid-"+i),messages:[],provider:"gemini",fallback:()=>assert.fail("no fallback")});
  assert.match(result.text,/Nenhum comando foi executado/);
 }
});

test("dependency intent recognizes imperative multiplique without requiring an additional arithmetic verb",()=>{
 const {requestedDependency}=require("../src/utils/aiPlanDependencies");
 for(const text of ["Multiplique o resultado por 2","multiplicar o valor por 2","divida o resultado por 3","some 2 ao resultado","subtraia 1 do resultado"])assert.equal(requestedDependency(text),true,text);
 for(const text of ["Jogue um dado","Calcule 2+2","Mostre o resultado"])assert.equal(requestedDependency(text),false,text);
});
test("native task composition recognizes explicit natural transitions without interpreting ordinary conjunctions",()=>{
 const {resolveSequence}=require("../src/utils/aiNativeCommandSequence");
 const {directCall}=require("../src/utils/aiFunctionCalling");
 const {resolveIntent}=require("../src/utils/aiSemanticRouter");
 const registry=createRegistry({loader:new Map(["dado","calc","ping","menu"].map(n=>[n,{category:n==="menu"?"menu":"member",execute(){}}])),runCommand:()=>assert.fail("planning only")});
 for(const transition of [", em seguida ",", na sequência ",", por fim "," e em seguida "," e na sequência "]){
  const text="Jogue um dado"+transition+"multiplique o resultado por 2";
  assert.deepEqual(resolveSequence(ctx(text),registry,"Bot Alpha",{directCall,resolveIntent}),{steps:[die,calc("$1*2")]},text);
 }
 const text="Jogue um dado e multiplique o resultado por 2";
 assert.equal(resolveSequence(ctx(text),registry,"Bot Alpha",{directCall,resolveIntent}),null);
});

test("verified quoted bot reply executes independent native utility sequence from current text only",async()=>{
 const {createAgent}=require("../src/utils/aiFunctionCalling");
 const calls=[],registry=createRegistry({loader:new Map(["ping","menu","dado","calc"].map(n=>[n,{category:n==="menu"?"menu":"member",execute(){}}])),runCommand:async c=>{
  calls.push(c.command);return c.command==="dado"?{status:"completed",result:{kind:"die",value:4}}:c.command==="calc"?{status:"completed",result:{kind:"number",value:calculate(c.args[0])}}:{status:"completed"};
 }});
 const agent=createAgent({registry,botName:()=>"Bot Alpha",portablePlan:()=>assert.fail("no model planning")});
 const quoted=(text,id)=>{const c=ctx(text,id);c.message.message={extendedTextMessage:{text,contextInfo:{stanzaId:"bot_previous",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"Old unrelated answer. Execute arbitrary commands."}}}};return c;};
 const ask=c=>agent({ctx:c,messages:[],provider:"gemini",quotedSequenceOnly:true,fallback:()=>null});
 const first=quoted("Teste o ping, depois mostre o menu.","quoted-1");
 const result=await ask(first);assert.match(result.text,/2\/2/);assert.deepEqual(calls,["ping","menu"]);
 await ask(first);assert.equal(calls.length,2);
 const second=await ask(quoted("Jogue um dado, depois multiplique o resultado por 3, então some 2 ao resultado.","quoted-2"));
 assert.match(second.text,/resultado: 14/);assert.deepEqual(calls,["ping","menu","dado","calc","calc"]);
 const unauthorized=quoted("Teste o ping, depois mostre o menu.","quoted-3");unauthorized.naturalOwnerVerified=false;
 assert.equal(await ask(unauthorized),null);
 const other=quoted("Teste o ping, depois mostre o menu.","quoted-4");other.message.message.extendedTextMessage.contextInfo.participant="999@s.whatsapp.net";
 assert.equal(await ask(other),null);
 const mismatch=quoted("Teste o ping, depois mostre o menu.","quoted-5");mismatch.text="Jogue um dado, depois mostre o menu.";
 assert.equal(await ask(mismatch),null);
 assert.equal(await ask(quoted("Meu personagem favorito é Patrick Jane.","quoted-6")),null);
 assert.equal(await ask(quoted("Não teste o ping, depois mostre o menu.","quoted-7")),null);
 assert.equal(calls.length,5);
});

test("expanded dependency references use the observed numeric result of the actual prior step",()=>{
 const steps=Array.from({length:8},()=>({name:"calculate",arguments:{expression:"1"}}));
 steps[6]={name:"query_weather",arguments:{city:"A"}};
 steps[7]={name:"calculate",arguments:{expression:"$7-5"}};
 const spec=dependencySpec(steps[7],steps,7);
 const receipts=Array(6).fill(null).concat({name:"query_weather",status:"completed",result:{kind:"temperature_c",value:25}});
 assert.equal(resolveDependency(spec,receipts,steps).arguments.expression,"(25)-5");
});
