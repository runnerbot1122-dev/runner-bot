"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createPreviewStore,TTL}=require("../src/utils/aiPlanPreview");
const chat="123@g.us",sender="333@s.whatsapp.net";
const ping={name:"bot_ping",arguments:{}},dice={name:"roll_dice",arguments:{}};
function ctx(text,id="one"){return {chat,sender,sessionId:"preview",isGroup:true,isOwner:true,naturalOwnerVerified:true,prefix:"7",text,message:{key:{id,fromMe:false,remoteJid:chat,participant:sender},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"}}};}
function fixture(steps=[ping,dice],now=Date.now){
 const calls=[],plans=[],store=createPreviewStore({now}),loader=new Map(["ping","dado","calc","devhost"].map(n=>[n,{category:n==="devhost"?"owner":"member",execute(){}}]));
 const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return c.command==="dado"?{status:"completed",result:{kind:"die",value:4}}:{status:"completed"};}});
 const agent=createAgent({registry,portablePreviews:store,portablePlan:async req=>{plans.push(req);return {steps};}});
 return {calls,plans,store,loader,ask:c=>agent({ctx:c,messages:[],provider:"gemini",fallback:async()=>({text:"fallback"})})};
}
test("optional dry run shows actual reviewed plan without dispatch and executes once on explicit request",async()=>{
 const h=fixture(),c=ctx("Planeje sem executar: teste o ping e jogue um dado");
 assert.match((await h.ask(c)).text,/nenhuma operação executada/i);assert.equal(h.calls.length,0);assert.equal(h.plans.length,1);
 assert.equal(h.plans[0].messages.at(-1).content,"teste o ping e jogue um dado");
 assert.match((await h.ask(ctx("Mostre o plano pendente","two"))).text,/roll_dice/);
 assert.equal(h.plans.length,1);assert.equal(h.calls.length,0);
 assert.match((await h.ask(ctx("Execute esse plano","three"))).text,/2\/2/);
 assert.deepEqual(h.calls.map(c=>c.command),["ping","dado"]);
 await h.ask(ctx("Execute esse plano","three"));
 assert.match((await h.ask(ctx("Execute esse plano","four"))).text,/Não há prévia/);
 assert.equal(h.calls.length,2);
});
test("preview validates the complete allowed plan, rejecting arbitrary tools and invalid schemas",async()=>{
 for(const steps of [[ping,{name:"eval",arguments:{}}],[ping,{name:"calculate",arguments:{expression:"1/0"}}],[ping,{name:"query_hosting",arguments:{view:"status"}}],[ping,ping]]){
  const h=fixture(steps);
  assert.match((await h.ask(ctx("Planeje sem executar: teste o ping e faça uma operação"))).text,/Nenhuma operação/);
  assert.equal(h.calls.length,0);assert.equal(h.store.get(ctx("qualquer")),null);
 }
});
test("preview is scoped, expires and is discarded on cancellation",async()=>{
 let now=0;const h=fixture([ping],()=>now);
 await h.ask(ctx("Planeje sem executar: teste o ping"));
 assert.match((await h.ask({...ctx("Execute esse plano","two"),sessionId:"other"})).text,/Não há prévia/);
 await h.ask(ctx("Cancele o plano","three"));
 assert.match((await h.ask(ctx("Execute esse plano","four"))).text,/Não há prévia/);
 await h.ask(ctx("Planeje sem executar: teste o ping","five"));now=TTL+1;
 assert.match((await h.ask(ctx("Execute esse plano","six"))).text,/expirou/);
 assert.equal(h.calls.length,0);
});
test("saved dependencies are revalidated and use observed results only on explicit execution",async()=>{
 const h=fixture([dice,{name:"calculate",arguments:{expression:"$1*3"}}]);
 await h.ask(ctx("Planeje sem executar: jogue um dado e calcule o resultado multiplicado por três"));
 assert.equal(h.calls.length,0);
 await h.ask(ctx("Execute esse plano","two"));
 assert.deepEqual(h.calls.map(c=>[c.command,c.args]),[["dado",[]],["calc",["(4)*3"]]]);
});
test("a removed command blocks the entire saved plan before any native execution",async()=>{
 const h=fixture();await h.ask(ctx("Planeje sem executar: teste o ping e jogue um dado"));
 h.loader.delete("dado");
 assert.match((await h.ask(ctx("Execute esse plano","two"))).text,/Nenhuma operação/);assert.equal(h.calls.length,0);
});

test("explicit ordered preview bypasses model and dispatch until execution is requested",async()=>{
 const h=fixture();
 const c=ctx("Planeje sem executar: teste o ping, depois jogue um dado");
 const preview=await h.ask(c);
 assert.match(preview.text,/bot_ping/);
 assert.match(preview.text,/roll_dice/);
 assert.equal(h.plans.length,0);
 assert.equal(h.calls.length,0);
 assert.match((await h.ask(ctx("Execute esse plano","two"))).text,/2\/2/);
 assert.deepEqual(h.calls.map(c=>c.command),["ping","dado"]);
});
test("invalid ordered preview never falls back to model or saves a partial plan",async()=>{
 for(const goal of ["teste o ping, depois execute o comando eval","teste o ping e depois teste o ping","teste o ping, então execute o comando calc 1/0"]){
  const h=fixture();
  assert.match((await h.ask(ctx("Planeje sem executar: "+goal))).text,/Nenhuma operação foi executada/);
  assert.equal(h.plans.length,0);
  assert.equal(h.calls.length,0);
  assert.equal(h.store.get(ctx("qualquer")),null);
 }
});
