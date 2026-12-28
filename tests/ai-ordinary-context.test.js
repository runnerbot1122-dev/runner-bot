"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {ordinary,contextNode}=require("../src/utils/aiOrdinaryContext");
const info={stanzaId:"fixture",participant:"555@s.whatsapp.net"};
test("ordinary context accepts supported message shapes without recursively inspecting unrelated payloads",()=>{
 for(const name of ["extendedTextMessage","audioMessage","imageMessage","videoMessage","documentMessage"]){
  assert.equal(contextNode({[name]:{contextInfo:info}}),info);
 }
 assert.equal(contextNode({documentWithCaptionMessage:{message:{documentMessage:{contextInfo:info}}}}),info);
 assert.equal(contextNode({interactiveMessage:{header:{imageMessage:{contextInfo:info}}}}),null);
 assert.equal(contextNode({imageMessage:{contextInfo:info}},{textOnly:true}),null);
});
test("ordinary context rejects private, expiring and ambiguous envelopes",()=>{
 for(const name of ["ephemeralMessage","viewOnceMessage","viewOnceMessageV2","viewOnceMessageV2Extension"]){
  const wrapped={[name]:{message:{imageMessage:{contextInfo:info}}}};
  assert.equal(ordinary(wrapped),false);
  assert.equal(contextNode(wrapped),null);
  assert.equal(contextNode({documentWithCaptionMessage:{message:wrapped}}),null);
 }
 for(const contextInfo of [{...info,expiration:60},{...info,ephemeralSettingTimestamp:1}]){
  assert.equal(contextNode({audioMessage:{contextInfo}}),null);
 }
 assert.equal(contextNode({audioMessage:{viewOnce:true,contextInfo:info}}),null);
 assert.equal(contextNode({audioMessage:{contextInfo:info},imageMessage:{contextInfo:info}}),null);
});
