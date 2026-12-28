"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {selectedPackage}=require("../src/utils/aiPollSdkVersion");
const {normalizeOfflineBase,encodeOfflinePoll,inspectOfflineExtensions}=require("../src/utils/aiPollWireAdapter");
const {verifyGitplogPoll}=require("../src/utils/gitplogPollVerifier");
const sdk=require(selectedPackage());
test("synthetic poll normalization preserves base options and secret without changing original input",async()=>{
 const raw=await sdk.generateWAMessageContent({poll:{name:"Fixture",values:["A","B"],selectableCount:1}},{});
 const codec=sdk.proto.Message,original=Buffer.from(codec.encode(codec.fromObject(raw)).finish());
 const base=normalizeOfflineBase(sdk,raw),key=Object.keys(base).find(k=>/^pollCreationMessage(?:V\d+)?$/.test(k));
 assert.deepEqual(base[key].options.map(o=>o.optionName),["A","B"]);
 assert.equal(base[key].selectableOptionsCount,1);
 assert.deepEqual(Buffer.from(base.messageContextInfo.messageSecret),Buffer.from(raw.messageContextInfo.messageSecret));
 assert.equal(Object.hasOwn(base[key],"hideParticipantName"),false);
 assert.equal(Object.hasOwn(base[key],"allowAddOption"),false);
 assert.deepEqual(Buffer.from(codec.encode(codec.fromObject(raw)).finish()),original);
});
test("selected SDK encodes explicit false once, with no duplicate fields",async()=>{
 const input={name:"Fixture",values:["A","B"],selectableCount:1,hideVoter:false,canAddOption:false};
 const result=await encodeOfflinePoll(input,{baileys:sdk});
 assert.deepEqual(inspectOfflineExtensions(result.bytes,result.envelopeTag),{hideParticipantName:false,allowAddOption:false});
});
test("Gitplog public advanced poll keeps expiry, privacy and options in the actual serializer",async()=>{
 if(selectedPackage()!=="gitplog"){
  // The official SDK has its own dedicated native and legacy suites.
  assert.equal(selectedPackage(),"@whiskeysockets/baileys");return;
 }
 const now=()=>Date.parse("2026-12-07T21:00:00.000Z");
 const p={name:"Fixture",values:["A","B"],selectableCount:1,hideVoter:true,canAddOption:false,endDate:new Date(now()+3600000).toISOString()};
 assert.deepEqual(await verifyGitplogPoll(p,{baileys:sdk,now}),{supported:true,unsupported:[]});
});
