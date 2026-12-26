"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {isAdvancedPollCommand,parseAdvancedPollCommand,previewAdvancedPoll}=require("../src/utils/gitplogPollCommand");
const now=()=>Date.parse("2026-01-01T00:00:00Z");
test("legacy syntax remains separate from explicit advanced mode",()=>{
 assert.equal(isAdvancedPollCommand("Café? | A | B"),false);
 assert.equal(isAdvancedPollCommand("avançada Café? | A | B"),true);
});
test("advanced settings and explicit false are preserved",()=>{
 assert.deepEqual(parseAdvancedPollCommand("avancada Qual? | A | B --end 1h --select=1 --show-voter --no-add-option",{now}),{name:"Qual?",values:["A","B"],selectableCount:1,endDate:"2026-01-01T01:00:00.000Z",hideVoter:false,canAddOption:false});
});
test("multiple selection and local image references preserve option order",()=>{
 const r=parseAdvancedPollCommand("advanced multi Qual? | A :: asset:red | B --hide-voter --can-add-option",{now});
 assert.deepEqual(r,{name:"Qual?",values:[{name:"A",imageId:"red"},"B"],selectableCount:0,hideVoter:true,canAddOption:true});
});
test("rejects unknown repeated contradictory flags and invalid dates",()=>{
 for(const tail of ["--foo","--hide-voter --show-voter","--select 3","--end 8d","--end 2026-02-30T00:00:00Z","--end yesterday","--can-add-option=maybe","--select","--end 0m"]){
  assert.throws(()=>parseAdvancedPollCommand("avancada Q | A | B "+tail,{now}),undefined,tail);
 }
});
test("rejects URL, path, missing options and duplicate labels",()=>{
 for(const body of ["Q | A :: https://example.invalid/a.png | B","Q | A :: asset:../a | B","Q | A | ","Q | A | a"]){
  assert.throws(()=>parseAdvancedPollCommand("avancada "+body,{now}));
 }
});
test("canonical UTC date accepted",()=>{
 for(const value of ["2026-01-02T00:00:00Z","2026-01-02T00:00:00.123Z"]){
  assert.equal(parseAdvancedPollCommand("avancada Q | A | B --end "+value,{now}).endDate,new Date(value).toISOString());
 }
});
test("read-only preview never calls socket and is restricted to authorized direct requests",()=>{
 let sends=0;
 const ctx={chat:"123@s.whatsapp.net",message:{key:{remoteJid:"123@s.whatsapp.net",fromMe:false}},sock:{sendMessage(){sends++;}}};
 const s="avancada Q | A :: asset:red | B --hide-voter --end 1h";
 assert.match(previewAdvancedPoll(ctx,s,{authorize:()=>true,now}),/Nenhuma enquete enviada/);
 assert.match(previewAdvancedPoll(ctx,s,{authorize:()=>true,now}),/imagem: red/);
 assert.match(previewAdvancedPoll(ctx,s,{authorize:()=>false,now}),/dono autorizado/);
 assert.match(previewAdvancedPoll({...ctx,isInternal:true},s,{authorize:()=>true,now}),/dono autorizado/);
 assert.equal(sends,0);
});
