"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {buildMissionTable}=require("../../../src/utils/aiMissionTable");
const {prepareGitplogTable,createGitplogTableAdapter,credit}=require("../gitplog-table");
const fixture={active:false,steps:[{label:"Hospedagem",status:"checked"},{label:"Sintaxe",status:"finding"},{label:"Workflows",status:"unconfirmed"},{label:"Recursos",status:"pending"}]};
test("actual mission table data maps directly to public Gitplog table contract",()=>{
 const payload=prepareGitplogTable(buildMissionTable(fixture));
 assert.deepEqual(payload,{table:{title:"Último diagnóstico",headers:["Consulta","Resultado"],rows:[["Hospedagem","Consulta confirmada"],["Sintaxe","Falha de sintaxe observada"],["Workflows","Sem confirmação"],["Recursos","Não concluída"]],footer:credit}});
 assert.equal(Object.hasOwn(payload,"identity"),false);
 assert.equal(fixture.steps[2].status,"unconfirmed");
});
test("integration rehearsal uses the exact documented method with no real socket",async()=>{
 const submitted=[];
 const fake={sendRichAIResponse:async(...args)=>submitted.push(args)};
 const result=await createGitplogTableAdapter(fake,{enabled:true}).sendTable("123@s.whatsapp.net",buildMissionTable(fixture));
 assert.deepEqual(submitted,[["123@s.whatsapp.net",prepareGitplogTable(buildMissionTable(fixture))]]);
 assert.equal(result.status,"submitted_unverified");
});
test("rejects invalid snapshots and retains the default unavailable transport",async()=>{
 assert.equal(buildMissionTable({active:false,steps:[{label:"X",status:"made_up"}]}),null);
 assert.equal(buildMissionTable({active:false,steps:[]}),null);
 let calls=0;
 const adapter=createGitplogTableAdapter({sendRichAIResponse:async()=>calls++});
 await assert.rejects(adapter.sendTable("123@s.whatsapp.net",buildMissionTable(fixture)),{code:"GITPLOG_TRANSPORT_UNAVAILABLE"});
 assert.equal(calls,0);
});
