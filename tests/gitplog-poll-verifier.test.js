"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {verifyGitplogPoll}=require("../src/utils/gitplogPollVerifier");
const now=()=>Date.parse("2026-01-01T00:00:00Z");
const base={name:"Teste",values:["A","B"],selectableCount:1};
const endDate="2026-01-01T01:00:00.000Z";
function sdk(change=()=>{},transportChange=()=>{}){
 return {encodeWAMessage(message){const copy=JSON.parse(JSON.stringify(message));transportChange(copy);return Buffer.concat([Buffer.from(JSON.stringify(copy)),Buffer.from([1])]);},generateWAMessageContent:async({poll})=>{
  const wire={name:poll.name,options:poll.values.map(optionName=>({optionName})),selectableOptionsCount:poll.selectableCount};
  if(poll.endDate)wire.endTime=poll.endDate.getTime();
  if(Object.hasOwn(poll,"canAddOption"))wire.allowAddOption=poll.canAddOption;
  if(Object.hasOwn(poll,"hideVoter"))wire.hideParticipantName=poll.hideVoter;
  change(wire);return {pollCreationMessageV3:wire};
 },proto:{Message:{fromObject:x=>x,encode:x=>({finish:()=>Buffer.from(JSON.stringify(x))}),decode:x=>JSON.parse(Buffer.from(x).toString())}}};
}
test("Gitplog-specific names and both explicit add-option values",async()=>{
 for(const canAddOption of [true,false]){
  assert.deepEqual(await verifyGitplogPoll({...base,endDate,canAddOption},{baileys:sdk(),now}),{supported:true,unsupported:[]});
 }
});
test("missing or altered values never pass including explicit false",async()=>{
 const result=await verifyGitplogPoll({...base,endDate,canAddOption:false},{baileys:sdk(w=>{w.endTime++;delete w.allowAddOption;}),now});
 assert.deepEqual(result.unsupported,["expiração","adição de opções"]);assert.equal(result.supported,false);
});
test("privacy preserves both explicit values in combination with expiry and add-option controls",async()=>{
 for(const hideVoter of [true,false])for(const canAddOption of [true,false])assert.deepEqual(await verifyGitplogPoll({...base,endDate,hideVoter,canAddOption},{baileys:sdk(),now}),{supported:true,unsupported:[]});
});
test("missing or inverted privacy never passes for either explicit value",async()=>{
 for(const hideVoter of [true,false])for(const change of [w=>delete w.hideParticipantName,w=>{w.hideParticipantName=!hideVoter;}])assert.deepEqual(await verifyGitplogPoll({...base,hideVoter},{baileys:sdk(change),now}),{supported:false,unsupported:["privacidade dos votos"]});
});

test("omitted settings accept native false defaults and reject unsolicited expiry or enabled flags",async()=>{
 assert.deepEqual(await verifyGitplogPoll(base,{baileys:sdk(w=>{w.hideParticipantName=false;w.allowAddOption=false;}),now}),{supported:true,unsupported:[]});
 assert.deepEqual(await verifyGitplogPoll(base,{baileys:sdk(w=>{w.endTime=Date.parse(endDate);w.hideParticipantName=true;w.allowAddOption=true;}),now}),{supported:false,unsupported:["expiração","adição de opções","privacidade dos votos"]});
});

test("native transport must preserve explicit settings and complete canonical poll payload",async()=>{
 const p={...base,endDate,hideVoter:true,canAddOption:false};
 const a=await verifyGitplogPoll(p,{baileys:sdk(()=>{},m=>{m.pollCreationMessageV3.hideParticipantName=false;}),now});
 assert.equal(a.supported,false);assert.deepEqual(a.unsupported,["privacidade dos votos"]);
 const b=await verifyGitplogPoll(p,{baileys:sdk(()=>{},m=>{m.unexpectedField=1;}),now});
 assert.equal(b.supported,false);assert.deepEqual(b.unsupported,["integridade do conteúdo"]);
 const invalid=sdk();invalid.encodeWAMessage=()=>Buffer.from([1,2,3]);
 await assert.rejects(verifyGitplogPoll(p,{baileys:invalid,now}),/poll_transport_invalid/);
});

test("in-place serializer mutation cannot rewrite the canonical comparison baseline",async()=>{
 const lib=sdk();
 const original=lib.encodeWAMessage;
 lib.encodeWAMessage=message=>{
  message.messageContextInfo={messageSecret:"unexpected mutation"};
  return original(message);
 };
 assert.deepEqual(await verifyGitplogPoll(base,{baileys:lib,now}),{supported:false,unsupported:["integridade do conteúdo"]});
});
