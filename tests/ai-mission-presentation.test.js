"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createMissionReceipts}=require("../src/utils/aiMissionReceipts");
const {createMissionPresentation,presentation,requestedPresentation}=require("../src/utils/aiMissionPresentation");
const sender="123@s.whatsapp.net";
function ctx(text="Mostre o último diagnóstico em lista interativa",patch={}){
 const sent=[];
 return {text,chat:sender,sender,sessionId:"a",isOwner:true,isGroup:false,naturalOwnerVerified:true,message:{key:{id:"fixture",remoteJid:sender,fromMe:false},message:{conversation:text}},sock:{sendMessage:async(...a)=>sent.push(a)},sent,...patch};
}
const steps=[{label:"Status local"},{label:"Sintaxe"},{label:"Workflows"},{label:"Recursos"}];
function fixture(){
 const receipts=createMissionReceipts(),c=ctx(),r=receipts.begin(c,steps),calls=[];
 receipts.mark(r,0,"checked");receipts.mark(r,1,"finding");receipts.mark(r,2,"unconfirmed");receipts.finish(r);
 const run=createMissionPresentation({receipts,getSettings:()=>({mode:"owner"}),deliver:async(_c,p)=>{calls.push(p);return true;}});
 return {receipts,c,calls,run};
}
test("snapshot contains only presentation data and cannot mutate the receipt",()=>{
 const f=fixture(),s=f.receipts.snapshot(f.c);
 assert.deepEqual(Object.keys(s).sort(),["active","steps"]);
 assert.deepEqual(Object.keys(s.steps[0]).sort(),["label","status"]);
 s.steps[0].status="unconfirmed";assert.equal(f.receipts.snapshot(f.c).steps[0].status,"checked");
 assert.equal(f.receipts.snapshot(ctx(undefined,{sessionId:"other"})),null);
});
test("interactive report preserves actual findings, unknowns, and pending states",async()=>{
 const f=fixture();assert.equal(await f.run(f.c),true);
 const p=f.calls[0];assert.equal(p.format,"list");assert.match(p.text,/2\/4/);
 assert.deepEqual(p.options.map(x=>x.description),["Consulta confirmada","Falha de sintaxe observada","Sem confirmação","Não concluída"]);
 assert.match(p.options[2].answer,/não comprova uma falha/);
});
test("four choices never disappear when buttons requested",async()=>{
 const f=fixture(),c=ctx("Mostre o diagnóstico com botões");
 await f.run(c);assert.equal(f.calls[0].format,"list");assert.equal(f.calls[0].options.length,4);assert.match(f.calls[0].text,/manter todas/);
});
test("table model is data only; live request explains unverified rendering",async()=>{
 const f=fixture(),p=presentation(f.receipts.snapshot(f.c),"table");
 assert.equal(p.kind,"table_draft");assert.equal(p.table.rows.length,4);
 assert.deepEqual(p.table.rows[2],["Workflows","Sem confirmação"]);
 const c=ctx("Mostre o diagnóstico em tabela nativa");
 await f.run(c);assert.match(c.sent[0][1].text,/ainda não tem renderização comprovada/);assert.equal(f.calls.length,0);
});
test("scope, quoted message, and disabled mode prevent presentation",async()=>{
 const f=fixture();
 for(const c of [ctx(undefined,{isOwner:false}),ctx(undefined,{isGroup:true}),ctx(undefined,{naturalOwnerVerified:false}),ctx(undefined,{isInternal:true}),ctx(undefined,{message:{...f.c.message,message:{extendedTextMessage:{text:f.c.text,contextInfo:{quotedMessage:{conversation:"old"}}}}}})])assert.equal(await f.run(c),false);
 const other=ctx(undefined,{sessionId:"other"});assert.equal(await f.run(other),true);assert.match(other.sent[0][1].text,/Não tenho/);
 assert.equal(f.calls.length,0);
 const off=createMissionPresentation({receipts:f.receipts,getSettings:()=>({mode:"off"})});assert.equal(await off(f.c),false);
 assert.equal(requestedPresentation("execute o diagnóstico"),null);
});
