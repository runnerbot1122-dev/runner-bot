"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createMissionReceipts,TTL,statusRequest}=require("../src/utils/aiMissionReceipts");
const {createNaturalDiagnostics}=require("../src/utils/aiNaturalDiagnostics");
const ctx=(text="status do diagnóstico",sessionId="a",chat="123@s.whatsapp.net")=>({text,sessionId,chat,sender:chat,isOwner:true,isGroup:false,naturalOwnerVerified:true,message:{key:{id:"fixture",remoteJid:chat,fromMe:false}}});
const steps=[{label:"Status local"},{label:"Sintaxe"}];
test("mission distinguishes observations, syntax findings and unknown results",()=>{
 const r=createMissionReceipts(),c=ctx(),m=r.begin(c,steps);
 assert.match(r.report(c),/em andamento/);
 assert.equal(r.mark(m,0,"checked"),true);
 assert.equal(r.mark(m,1,"finding"),true);
 r.finish(m);
 assert.match(r.report(c),/2\/2 consultas com resultado confirmado/);
 assert.match(r.report(c),/falha de sintaxe observada/);
 assert.match(r.report(c),/não significa/);
});
test("no sharing across scope, no unauthorized report, expiry and clear",()=>{
 let now=1;const r=createMissionReceipts({now:()=>now}),c=ctx(),m=r.begin(c,steps);
 r.mark(m,0,"unconfirmed");r.finish(m);
 assert.match(r.report(c),/sem confirmação/);
 assert.match(r.report(ctx(undefined,"other")),/Nenhum/);
 assert.match(r.report(ctx(undefined,undefined,"456@s.whatsapp.net")),/Nenhum/);
 assert.equal(r.report({...c,naturalOwnerVerified:false}),null);
 assert.equal(r.report({...c,sender:"456@s.whatsapp.net"}),null);
 now+=TTL;assert.match(r.report(c),/Nenhum/);
 const next=r.begin(c,steps);r.clear(c);assert.equal(r.mark(next,0,"checked"),false);
});
test("explicit diagnostic status grammar only",()=>{
 assert.equal(statusRequest("Status do último diagnóstico"),true);
 assert.equal(statusRequest("status da missão"),true);
 for(const x of ["status do servidor","execute diagnóstico","continue","reinicia o bot"])assert.equal(statusRequest(x),false);
});
test("natural diagnostics records outcomes and status never reads tools again",async()=>{
 const r=createMissionReceipts();let reads=0;
 const run=createNaturalDiagnostics({receipts:r,registry:{list:()=>[{name:"query_hosting"},{name:"query_github"}]},readHosting:async(_c,view)=>{reads++;return {view,lines:["fixture private metric"]};},readTool:async()=>{reads++;throw Error("fixture secret");}});
 const c=ctx("mostre o status da hospedagem e o CI do github");
 const result=await run(c);
 assert.ok(result?.diagnostic);assert.equal(reads,2);
 const status=await run(ctx());assert.equal(reads,2);
 assert.match(status.text,/1\/2/);assert.match(status.text,/sem confirmação/);
 assert.doesNotMatch(status.text,/fixture private metric|fixture secret/);
});

test("contextual diagnostic questions distinguish findings from unconfirmed checks",()=>{
 const {missionQuery}=require("../src/utils/aiMissionReceipts");
 const r=createMissionReceipts(),c=ctx(),m=r.begin(c,[{label:"Sintaxe"},{label:"CI"},{label:"Recursos"}]);
 r.mark(m,0,"finding");r.mark(m,1,"unconfirmed");r.mark(m,2,"checked");r.finish(m);
 const f=missionQuery("O que falhou no diagnóstico?"),p=missionQuery("O que falta no diagnóstico?"),n=missionQuery("Qual o próximo passo da missão?");
 assert.deepEqual([f,p,n],["findings","pending","next"]);
 assert.match(r.report(c,f),/Sintaxe/);assert.doesNotMatch(r.report(c,f),/CI/);
 assert.match(r.report(c,p),/CI/);assert.doesNotMatch(r.report(c,p),/Recursos|Sintaxe/);
 assert.match(r.report(c,n),/Sintaxe/);assert.match(r.report(c,n),/CI/);
 assert.match(r.report(c,n),/Nenhuma ferramenta foi executada/);
 assert.equal(missionQuery("repita o diagnóstico"),null);
 assert.equal(r.report({...c,isOwner:false},n),null);
});
test("contextual diagnostic queries never dispatch tools",async()=>{
 const r=createMissionReceipts(),c=ctx(),m=r.begin(c,steps);r.mark(m,0,"checked");r.mark(m,1,"unconfirmed");r.finish(m);
 const run=createNaturalDiagnostics({receipts:r,registry:{list:()=>{throw Error("unexpected tool registry");}},readHosting:()=>{throw Error("unexpected");},readTool:()=>{throw Error("unexpected");}});
 const result=await run(ctx("O que falta no diagnóstico?"));
 assert.equal(result.diagnostic,true);assert.match(result.text,/Sintaxe/);assert.doesNotMatch(result.text,/Status local/);
});
