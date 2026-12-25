"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const sdk=require("@whiskeysockets/baileys");
const {prepare,fixture}=require("../src/utils/aiRichEngineV2");
const {inspectQuoted,formatShape}=require("../src/utils/aiRichShape");
for(const chat of ["123@s.whatsapp.net","456@lid","123-456@g.us"]){
 test("classic3 codec "+chat,()=>{
  const m=prepare(fixture(),{baileys:sdk,chat,variant:"classic3"});
  const rich=m.message.message.botForwardedMessage.message.richResponseMessage;
  assert.deepEqual(rich.submessages.map(x=>x.messageType),[2,4,2]);
  assert.equal(rich.submessages[0].messageText,fixture().title);
  assert.deepEqual(rich.submessages[1].tableMetadata.rows.map(r=>r.items),[fixture().headers,...fixture().rows]);
  assert.equal(rich.submessages[2].messageText,"Runner — teste de compatibilidade");
  assert.ok(!rich.unifiedResponse?.data?.length);
  assert.ok(!rich.contextInfo?.forwardedAiBotMessageInfo);
 });
}
test("inspector reports block order without cell content",()=>{
 const r=inspectQuoted({extendedTextMessage:{contextInfo:{quotedMessage:{botForwardedMessage:{message:{richResponseMessage:{submessages:[{messageType:2,messageText:"PRIVATE"},{messageType:4,tableMetadata:{title:"PRIVATE"}},{messageType:2,messageText:"PRIVATE"}]}}}}}}});
 assert.deepEqual(r.blockTypes,["2:texto","4:tabela","2:texto"]);
 assert.ok(!formatShape(r).includes("PRIVATE"));
});
