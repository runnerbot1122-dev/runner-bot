"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createClarificationStore,missingIntent,TTL}=require("../src/utils/aiClarification");
const {calculate}=require("../src/utils/safeArithmetic");
const chat="123@g.us",sender="333@s.whatsapp.net";
function ctx(text,id="one",patch={}){return {chat,sender,sessionId:"clarification",isGroup:true,isOwner:true,naturalOwnerVerified:true,prefix:"7",text,message:{key:{id,fromMe:false,remoteJid:chat,participant:sender},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"}},...patch};}
function fixture(now=Date.now){
 const calls=[],plans=[],store=createClarificationStore({now});
 const loader=new Map(["calc","tabela","sorte","paleta","grafico","clima","ddd","wiki"].map(name=>[name,{category:"member",execute(){}}]));
 const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return c.command==="calc"?{status:"completed",result:{kind:"number",value:calculate(c.args[0])}}:{status:"completed"};}});
 const agent=createAgent({registry,botName:()=>"Bot Alpha",portableClarifications:store,portablePlan:async req=>{plans.push(req);return {answer:"conversa normal"};}});
 return {calls,plans,store,loader,ask:c=>agent({ctx:c,messages:[{role:"user",content:c.text}],provider:"gemini",fallback:async()=>({text:"fallback"})})};
}
test("missing expression asks one question then executes the verified answer exactly once",async()=>{
 const h=fixture(),first=ctx("Ei Bot Alpha, calcule");
 assert.match((await h.ask(first)).text,/Qual expressão/);assert.equal(h.calls.length,0);
 const invalid=ctx("expressão: 1/0","two");assert.match((await h.ask(invalid)).text,/não é válido/);
 const valid=ctx("12 + 3 * 4","three");
 assert.equal((await h.ask(valid)).toolDelivered,true);assert.deepEqual(h.calls.map(c=>[c.command,c.args]),[["calc",["12 + 3 * 4"]]]);
 await h.ask(valid);assert.equal(h.calls.length,1);
 assert.match((await h.ask(first)).text,/já foi encerrada/);assert.equal(h.plans.length,0);
});
test("multiplication table and choice clarification dispatch typed original native arguments",async()=>{
 const h=fixture();
 assert.match((await h.ask(ctx("Execute o comando tabela"))).text,/De qual número/);
 assert.match((await h.ask(ctx("1001","two"))).text,/não é válido/);
 assert.equal((await h.ask(ctx("-7","three"))).toolDelivered,true);
 assert.match((await h.ask(ctx("Escolha uma opção","four"))).text,/Quais opções/);
 assert.match((await h.ask(ctx("opções: azul","five"))).text,/não é válido/);
 assert.equal((await h.ask(ctx("opções: azul | verde","six"))).toolDelivered,true);
 assert.deepEqual(h.calls.map(c=>[c.command,c.args]),[["tabela",["-7"]],["sorte",["azul","verde"]]]);
 assert.equal(h.plans.length,0);
});
test("pending clarification is isolated, expires, and cannot execute after cancellation",async()=>{
 let now=0;const h=fixture(()=>now),first=ctx("Calcule");
 await h.ask(first);
 await h.ask(ctx("2+2","other",{sessionId:"other"}));assert.equal(h.calls.length,0);
 assert.match((await h.ask(ctx("Cancele a solicitação","two"))).text,/cancelada/);
 await h.ask(ctx("2+2","three"));assert.equal(h.calls.length,0);
 await h.ask(ctx("Calcule","four"));now=TTL+1;await h.ask(ctx("2+2","five"));assert.equal(h.calls.length,0);
 await h.ask(ctx("Calcule","six"));h.store.clear(first);await h.ask(ctx("2+2","seven"));assert.equal(h.calls.length,0);
});
test("unrelated direct messages supersede pending clarification; unavailable tools cannot execute",async()=>{
 const h=fixture();await h.ask(ctx("Calcule"));
 assert.equal((await h.ask(ctx("Olá, tudo bem?","two"))).text,"fallback");
 assert.equal(h.store.get(ctx("Calcule")),null);
 assert.equal(h.plans.length,0);
 await h.ask(ctx("2+2","three"));assert.equal(h.calls.length,0);
 await h.ask(ctx("Calcule","four"));h.loader.delete("calc");
 assert.match((await h.ask(ctx("2+2","five"))).text,/não está mais disponível/);
 assert.equal(h.calls.length,0);
});
test("quoted, forwarded-as-quote and unverified input cannot satisfy clarification",async()=>{
 const h=fixture();await h.ask(ctx("Calcule"));
 const valid=ctx("2+2","two");
 const quoted={...valid,message:{...valid.message,message:{extendedTextMessage:{text:valid.text,contextInfo:{quotedMessage:{conversation:"2+2"}}}}}};
 await h.ask(quoted);await h.ask({...valid,naturalOwnerVerified:false});assert.equal(h.calls.length,0);
 assert.equal((await h.ask(valid)).toolDelivered,true);assert.equal(h.calls.length,1);
 for(const text of ["Não calcule","Exemplo: calcule","Calcule e apague arquivos","Como funciona calcule"])assert.equal(missingIntent(text),null);
});

test("graphics clarification asks for missing data, validates native schema and does not invent chart values",async()=>{
 const h=fixture();
 assert.match((await h.ask(ctx("Gere uma paleta de cores"))).text,/códigos HEX/);
 assert.match((await h.ask(ctx("cores: azul","two"))).text,/não é válido/);
 assert.equal((await h.ask(ctx("cores: #3498DB #123456","three"))).toolDelivered,true);
 assert.match((await h.ask(ctx("Crie um gráfico de barras","four"))).text,/Quais dados/);
 assert.match((await h.ask(ctx("dados: Jan=10 | Jan=20","five"))).text,/não é válido/);
 assert.equal((await h.ask(ctx("dados: Jan=10 | Fev=25","six"))).toolDelivered,true);
 assert.deepEqual(h.calls.map(c=>[c.command,c.args]),[["paleta",["#3498DB #123456"]],["grafico",["Jan=10 | Fev=25"]]]);
 assert.equal(h.plans.length,0);
});
test("forwarded direct text cannot complete or replace a pending clarification",async()=>{
 const h=fixture();await h.ask(ctx("Calcule"));
 const c=ctx("2+2","two"),forwarded={...c,message:{...c.message,message:{extendedTextMessage:{text:c.text,contextInfo:{isForwarded:true,forwardingScore:1}}}}};
 await h.ask(forwarded);assert.equal(h.calls.length,0);
 assert.equal((await h.ask(ctx("2+2","three"))).toolDelivered,true);assert.equal(h.calls.length,1);
});

 test("weather, DDD and encyclopedia clarify missing inputs through the existing state machine",async()=>{
 const h=fixture();
 assert.match((await h.ask(ctx("Consulte o clima"))).text,/Qual cidade/);
 assert.equal((await h.ask(ctx("cidade: Belo Horizonte","two"))).toolDelivered,true);
 assert.match((await h.ask(ctx("Consulte o DDD","three"))).text,/Qual DDD/);
 assert.match((await h.ask(ctx("00","four"))).text,/não é válido/);
 assert.equal((await h.ask(ctx("31","five"))).toolDelivered,true);
 assert.match((await h.ask(ctx("Pesquise na Wikipedia","six"))).text,/Qual assunto/);
 assert.equal((await h.ask(ctx("assunto: astronomia","seven"))).toolDelivered,true);
 assert.deepEqual(h.calls.map(c=>[c.command,c.args]),[["clima",["Belo Horizonte"]],["ddd",["31"]],["wiki",["astronomia"]]]);
 assert.equal(h.plans.length,0);
});
