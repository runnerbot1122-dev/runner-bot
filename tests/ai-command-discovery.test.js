"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {request}=require("../src/utils/aiCommandDiscovery");
const chat="123@g.us",sender="333@s.whatsapp.net";
function ctx(text,id="one"){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"discovery",prefix:"7",text,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}}};}
function fixture(){
 const calls=[],ping={name:["ping","latencia","collision"],category:"member",execute(){}};
 const loader=new Map([["ping",ping],["latencia",ping],["collision",{category:"owner",execute(){}}],["calc",{category:"member",execute(){}}],["tabela",{category:"member",execute(){}}],["fazernick",{category:"member",execute(){}}],["devhost",{category:"owner",execute(){}}],["eval",{category:"owner",execute(){}}]]);
 const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return {status:"completed"};}});
 const agent=createAgent({registry,botName:()=>"Bot Alpha",portablePlan:()=>assert.fail("explicit request is local")});
 return {calls,loader,registry,ask:c=>agent({ctx:c,messages:[],provider:"gemini",fallback:async()=>({text:"fallback"})})};
}
test("runtime catalog only contains reviewed loaded commands and genuine aliases",async()=>{
 const h=fixture(),c=ctx("Liste as ferramentas do Agent");
 const list=h.registry.catalog(c);assert.equal(list.length,4);
 assert.deepEqual(list.find(t=>t.command==="ping").aliases,["ping","latencia"]);
 const result=await h.ask(c);assert.match(result.text,/4\)/);assert.doesNotMatch(result.text,/eval|devhost|collision/);
 h.loader.delete("ping");
 assert.doesNotMatch((await h.ask(c)).text,/ping:/);
 assert.equal(h.calls.length,0);
});
test("local command help resolves actual aliases and never calls model or executes command",async()=>{
 const h=fixture(),c=ctx("Como usar o comando latencia");
 const result=await h.ask(c);assert.match(result.text,/execute o comando ping/);assert.match(result.text,/latencia/);
 assert.equal(h.calls.length,0);
 assert.match((await h.ask(ctx("Como usar o comando eval"))).text,/não está disponível/);
});
test("explicit invocation resolves reviewed alias and typed parameters via native dispatcher",async()=>{
 const h=fixture();
 for(const [text,id] of [["Ei Bot Alpha, execute o comando latencia","a"],["Execute o comando calc 2+3*4","b"],["Use o comando tabela -9","c"],["Execute o comando fazernick Meu Nick","d"]]){
  assert.equal((await h.ask(ctx(text,id))).toolDelivered,true,text);
 }
 assert.deepEqual(h.calls.map(c=>[c.command,c.args]),[["ping",[]],["calc",["2+3*4"]],["tabela",["-9"]],["fazernick",["Meu Nick"]]]);
});
test("unknown aliases and invalid parameters are rejected locally with no dispatch",async()=>{
 const h=fixture();
 for(const text of ["Execute o comando eval","Execute o comando collision","Execute o comando devhost status","Execute o comando tabela 1001","Execute o comando calc 2/0","Execute o comando ping extra"]){
  const result=await h.ask(ctx(text));assert.match(result.text,/não está disponível|Argumentos inválidos/,text);
 }
 assert.equal(h.calls.length,0);assert.equal(request("não execute o comando ping"),null);
 assert.equal(request("Exemplo: execute o comando ping"),null);
});
test("explicit discovery is owner scoped and does not trust quoted command text",async()=>{
 const h=fixture(),c=ctx("Execute o comando ping");
 const q={...c,message:{...c.message,message:{extendedTextMessage:{text:c.text,contextInfo:{quotedMessage:{conversation:"ping"}}}}}};
 assert.equal((await h.ask(q)).text,"fallback");assert.equal((await h.ask({...c,naturalOwnerVerified:false})).text,"fallback");assert.equal(h.calls.length,0);
});

test("natural questions about a command use local help instead of executing it",async()=>{
 const h=fixture();
 for(const text of ["Pra que serve o comando ping?","Qual é a função do comando latencia?","O que o comando ping faz?","O que faz o comando ping?","Pode me explicar o comando ping?","Como uso o comando ping?","Ei Bot Alpha, consegue explicar o comando ping?"]){
  assert.equal(request(text,"Bot Alpha")?.kind,"inspect",text);
  assert.match((await h.ask(ctx(text))).text,/execute o comando ping/,text);
 }
 assert.match((await h.ask(ctx("Pra que serve o comando eval?"))).text,/não está disponível/);
 assert.equal(h.calls.length,0);
 for(const text of ["Não execute o comando ping","Pra que serve o comando ping e depois execute calc","O que o comando ping faz e depois execute ping","Exemplo: pode me explicar o comando ping"]){
  assert.equal(request(text,"Bot Alpha"),null,text);
 }
});
