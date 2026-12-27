"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {planWithTextProvider,createPortableAgent}=require("../src/utils/aiPortableAgent");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createTaskLedger}=require("../src/utils/aiTaskLedger");
const chat="123@g.us",sender="333@s.whatsapp.net";
const menu={name:"show_menu",arguments:{}},palette={name:"color_palette",arguments:{colors:["#123ABC"]}};
function ctx(text,id="one"){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"review",prefix:"7",text,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}}};}
function fixture(runner){const calls=[];const registry=createRegistry({loader:new Map([["menu",{category:"menu",execute(){}}],["paleta",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return runner?runner(c):{status:"completed"};}});return {registry,calls};}
test("invalid provider JSON is repaired once with an alternate provider and no raw output",async()=>{
 const requests=[];
 const result=await planWithTextProvider({messages:[{role:"user",content:"mostre o menu"}],declarations:[{name:menu.name}],provider:"gemini"},{ask:async(p,m,f)=>{
  requests.push({p,m,f});
  if(requests.length===1)return {provider:"gemini",text:"malformed private fixture"};
  assert.equal(p,"openrouter");assert.deepEqual(f,["nvidia"]);assert.ok(!JSON.stringify(m).includes("malformed private fixture"));
  return {provider:p,text:JSON.stringify({steps:[menu]})};
 }});
 assert.deepEqual(result,{steps:[menu],provider:"openrouter"});assert.equal(requests.length,2);
});
test("invalid model output cannot create an unbounded repair loop",async()=>{
 let count=0;
 const result=await planWithTextProvider({messages:[{role:"user",content:"mostre o menu"}],declarations:[],provider:"gemini"},{ask:async p=>{count++;return {provider:p,text:"invalid"};}});
 assert.equal(result,null);assert.equal(count,2);
});
test("invalid known arguments may be repaired before the first operation",async()=>{
 const {registry,calls}=fixture();let repairs=0;
 const c=ctx("quero que você abra o menu e gere uma paleta");
 const run=createPortableAgent({registry,plan:async()=>({steps:[menu,{...palette,arguments:{colors:["not a color"]}}]}),repairPlan:async input=>{repairs++;assert.deepEqual(input.repair.names,[menu.name,palette.name]);assert.equal(calls.length,0);return {steps:[menu,palette]};}});
 const result=await run({ctx:c,messages:[],provider:"gemini",declarations:registry.list(c),fallback:()=>assert.fail("unexpected fallback")});
 assert.match(result.text,/2\/2/);assert.equal(repairs,1);assert.deepEqual(calls.map(x=>x.command),["menu","paleta"]);
});
test("repair cannot replace tools or repair injected arguments",async()=>{
 for(const [bad,expectRepair] of [[{...palette,arguments:{colors:["invalid"]}},1],[{...palette,arguments:{colors:["#123ABC"],chat:"other"}},0],[{name:"unregistered",arguments:{}},0]]){
  const {registry,calls}=fixture();let repairs=0;const c=ctx("quero abrir o menu e gerar a paleta");
  const run=createPortableAgent({registry,plan:async()=>({steps:[menu,bad]}),repairPlan:async()=>{repairs++;return {steps:[palette,menu]};}});
  assert.match((await run({ctx:c,messages:[],provider:"gemini",declarations:registry.list(c),fallback:()=>assert.fail("unexpected fallback")})).text,/Nenhuma operação/);
  assert.equal(repairs,expectRepair);assert.equal(calls.length,0);
 }
});
test("direct command uses the same receipt ledger and cannot dispatch twice",async()=>{
 const {registry,calls}=fixture();const ledger=createTaskLedger();
 const run=createAgent({registry,portableLedger:ledger,portablePlan:()=>assert.fail("direct command needs no model")});
 const c=ctx("execute menu");const options={ctx:c,messages:[],provider:"gemini",fallback:()=>assert.fail("unexpected fallback")};
 assert.equal((await run(options)).toolDelivered,true);
 assert.match((await run(options)).text,/Tarefa concluída: 1\/1/);
 assert.equal(calls.length,1);assert.deepEqual(ledger.latest(c),{state:"completed",steps:[{name:menu.name,status:"completed"}]});
});
test("uncertain native command is never replayed or repaired",async()=>{
 const {registry,calls}=fixture(async()=>({status:"unconfirmed"}));const ledger=createTaskLedger();
 const run=createAgent({registry,portableLedger:ledger,portablePlan:()=>assert.fail("no plan"),portableRepairPlan:()=>assert.fail("no repair after execution")});
 const c=ctx("execute menu");const options={ctx:c,messages:[],provider:"gemini",fallback:()=>assert.fail("no fallback")};
 assert.match((await run(options)).text,/0\/1/);assert.match((await run(options)).text,/Tarefa interrompida/);assert.equal(calls.length,1);
});
