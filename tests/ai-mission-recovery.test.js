"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createMissionReceipts,recoveryRequest,TTL}=require("../src/utils/aiMissionReceipts");
const {createNaturalDiagnostics}=require("../src/utils/aiNaturalDiagnostics");
let seq=0;
const sender="123@s.whatsapp.net";
const request="Repita apenas as consultas pendentes do diagnóstico";
function ctx(text,extra={}){return {text,chat:sender,sender,sessionId:"a",isOwner:true,isGroup:false,naturalOwnerVerified:true,message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},...extra};}
function fixture(){
 let now=1,fail=true,available=true;const calls=[],receipts=createMissionReceipts({now:()=>now});
 const run=createNaturalDiagnostics({receipts,registry:{list:()=>[{name:"query_hosting"},...(available?[{name:"query_github"}]:[])]},readHosting:async(_c,view)=>{calls.push(view);return {view,lines:["fixture"]};},readTool:async()=>{calls.push("ci");if(fail)throw Error("fixture");return {lines:["fixture"]};}});
 return {run,calls,receipts,fix:()=>fail=false,disable:()=>available=false,advance:ms=>now+=ms};
}
test("explicit recovery grammar does not accept ambiguous or mutating requests",()=>{
 assert.equal(recoveryRequest(request),true);
 assert.equal(recoveryRequest("Retome somente as etapas não confirmadas da missão"),true);
 for(const s of ["continue","repita o diagnóstico","não repita as consultas pendentes do diagnóstico","repita as consultas pendentes do diagnóstico e reinicie"])assert.equal(recoveryRequest(s),false);
});
test("recovery only reads pending steps and preserves confirmed results",async()=>{
 const f=fixture(),c=ctx("mostre o status da hospedagem e o CI do github");
 await f.run(c);assert.deepEqual(f.calls,["status","ci"]);
 f.fix();const r=await f.run(ctx(request));assert.match(r.text,/Retomada: 1\/1/);
 assert.deepEqual(f.calls,["status","ci","ci"]);
 assert.match(f.receipts.report(c),/2\/2/);
 const repeat=await f.run(ctx(request));assert.match(repeat.text,/já foi utilizada/);assert.equal(f.calls.length,3);
});
test("missing, expired, other scope and unavailable recovery never dispatch reads",async()=>{
 const f=fixture(),c=ctx("mostre o status da hospedagem e o CI do github");
 assert.match((await f.run(ctx(request))).text,/Não tenho/);
 await f.run(c);assert.equal(f.calls.length,2);
 assert.match((await f.run(ctx(request,{sessionId:"other"}))).text,/Não tenho/);
 assert.match((await f.run(ctx(request,{naturalOwnerVerified:false}))).text,/privado do dono/);
 f.disable();assert.match((await f.run(ctx(request))).text,/indisponível/);assert.equal(f.calls.length,2);
 f.advance(TTL);assert.match((await f.run(ctx(request))).text,/Não tenho/);
});
test("syntax findings and complete missions are not eligible for recovery",async()=>{
 const f=fixture();f.fix();await f.run(ctx("mostre o status da hospedagem e o CI do github"));
 assert.match((await f.run(ctx(request))).text,/Todas as consultas/);assert.equal(f.calls.length,2);
});

test("hosting recovery updates the original receipt index, not the retry index",async()=>{
 const receipts=createMissionReceipts(),calls=[];
 let fail=true;
 const run=createNaturalDiagnostics({receipts,registry:{list:()=>[{name:"query_hosting"}]},readHosting:async(_c,view)=>{
  calls.push(view);
  if(view==="version"&&fail)throw Error("fixture");
  return {view,lines:["fixture"]};
 }});
 const c=ctx("quero saber memória e versão do bot");
 await run(c);
 assert.deepEqual(calls,["resources","version"]);
 assert.deepEqual(receipts.snapshot(c).steps.map(s=>s.status),["checked","unconfirmed"]);
 fail=false;
 await run(ctx(request));
 assert.deepEqual(calls,["resources","version","version"]);
 assert.deepEqual(receipts.snapshot(c).steps.map(s=>s.status),["checked","checked"]);
});
test("unsuccessful recovery records unconfirmed at the original index",async()=>{
 const f=fixture(),c=ctx("mostre o status da hospedagem e o CI do github");
 await f.run(c);await f.run(ctx(request));
 assert.deepEqual(f.calls,["status","ci","ci"]);
 assert.deepEqual(f.receipts.snapshot(c).steps.map(s=>s.status),["checked","unconfirmed"]);
 assert.match(f.receipts.report(c,"pending"),/sem confirmação/);
});
