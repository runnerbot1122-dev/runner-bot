"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createSelfDiagnostics,intent}=require("../src/utils/aiSelfDiagnostics");
const {createProviderHealth}=require("../src/utils/aiProviderHealth");
const {createTaskLedger}=require("../src/utils/aiTaskLedger");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const jid="333@s.whatsapp.net";
function ctx(text,id="request",patch={}){
 return {chat:jid,sender:jid,isOwner:true,isGroup:false,naturalOwnerVerified:true,sessionId:"diagnostic",text,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id,remoteJid:jid,fromMe:false},message:{conversation:text}},...patch};
}
const declarations=[{name:"bot_ping"}];
test("local provider report distinguishes missing keys, cooldown and lack of live evidence",()=>{
 let now=10;
 const health=createProviderHealth({now:()=>now});
 health.failure("gemini",{code:"rate_limit",message:"PRIVATE_ERROR"});
 const diag=createSelfDiagnostics({health,env:{GEMINI_API_KEY:"PRIVATE_KEY",NVIDIA_API_KEY:"OTHER_KEY",OPENROUTER_API_KEY:" "}});
 const result=diag(ctx("diagnóstico da IA"),{declarations});
 assert.equal(result.diagnostic,true);
 assert.match(result.text,/gemini: configurado; prioridade temporariamente reduzida/);
 assert.match(result.text,/nvidia: configurado; sem sinal ativo de cooldown/);
 assert.match(result.text,/openrouter: não configurado/);
 assert.match(result.text,/Não constituem teste de conectividade/);
 assert.doesNotMatch(result.text,/PRIVATE|OTHER_KEY/);
 now+=30000;
 assert.match(diag(ctx("diagnóstico da IA"),{declarations}).text,/gemini: configurado; sem sinal ativo de cooldown/);
 const unavailable=createSelfDiagnostics({env:{GEMINI_API_KEY:"secret"},health:{cooldowns(){throw Error("private");}}});
 assert.match(unavailable(ctx("status dos provedores")).text,/sinais locais indisponíveis/);
});
test("self-diagnostic rejects unverified or quoted requests and withholds process hints in groups",()=>{
 const diag=createSelfDiagnostics({env:{GEMINI_API_KEY:"secret"}});
 const c=ctx("autodiagnóstico");
 assert.equal(diag({...c,naturalOwnerVerified:false}),null);
 assert.equal(diag({...c,message:{...c.message,message:{extendedTextMessage:{text:c.text,contextInfo:{quotedMessage:{conversation:c.text}}}}}}),null);
 const chat="123@g.us";
 const group={...c,chat,isGroup:true,message:{...c.message,key:{...c.message.key,remoteJid:chat,participant:jid}}};
 assert.match(diag(group).text,/privado do dono/);
 assert.doesNotMatch(diag(group).text,/gemini|configurado/);
 assert.equal(intent("não faça diagnóstico da IA"),false);
 assert.equal(intent("ei Bot Alpha, diagnóstico da IA","Bot Alpha"),true);
});
test("agent diagnostics use only recent scoped receipts and bypass model and command dispatch",async()=>{
 const ledger=createTaskLedger(),c=ctx("execute ping","old"),task=ledger.begin(c,[{name:"bot_ping",arguments:{}}]).task;
 ledger.step(c,task,0,"unconfirmed");
 const registry={list:()=>declarations,execute:()=>assert.fail("diagnostics must not execute a command")};
 const agent=createAgent({registry,portableLedger:ledger,portablePlan:()=>assert.fail("no planner"),botName:()=>"Bot Alpha",selfDiagnostics:createSelfDiagnostics({env:{},health:createProviderHealth()})});
 const ask=c=>agent({ctx:c,messages:[],provider:"gemini",fallback:()=>assert.fail("no fallback")});
 const report=await ask(ctx("Bot Alpha, diagnóstico da IA"));
 assert.match(report.text,/1 não confirmadas/);
 assert.match(report.text,/Nenhuma consulta externa/);
 const other=await ask(ctx("diagnóstico da IA","other",{sessionId:"different"}));
 assert.match(other.text,/0 não confirmadas/);
});
