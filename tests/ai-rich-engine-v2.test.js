"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const sdk=require("@whiskeysockets/baileys");
const {fixture,buildModel,prepare,matrix}=require("../src/utils/aiRichEngineV2");
const channel={forwardedNewsletterMessageInfo:{newsletterJid:"123@newsletter",serverMessageId:42,newsletterName:"Runner"}};
const variants=["classic","unified","hybrid"];
const chats=["123@s.whatsapp.net","456@lid","123-456@g.us"];
const id="12345678-1234-1234-1234-123456789abc";
const input={title:"Teste 🧪",headers:["A","B","C"],rows:[["A | B","ação",0],[true,false,"🌎"]]};
for(const chat of chats)for(const variant of variants)for(const brand of [null,channel]){
 test(variant+" "+chat+" channel="+Boolean(brand),()=>{
  const p=prepare(input,{baileys:sdk,chat,channel:brand,variant,responseId:id});
  assert.equal(p.message.key.remoteJid,chat);assert.ok(p.bytes>0);assert.equal(p.channel,Boolean(brand));
  const rich=p.message.message.botForwardedMessage.message.richResponseMessage;
  assert.equal(Boolean(rich.contextInfo?.forwardedNewsletterMessageInfo),Boolean(brand));
  assert.ok(!rich.contextInfo?.forwardedAiBotMessageInfo);
  if(variant!=="classic"){
   const model=JSON.parse(Buffer.from(rich.unifiedResponse.data).toString());
   assert.equal(model.response_id,id);assert.equal(model.sections[0].view_model.primitive.text,input.title);
   assert.deepEqual(model.sections[1].view_model.primitive.rows.map(r=>r.cells),[input.headers,["A | B","ação","0"],["Ativado","Desativado","🌎"]]);
  }else assert.ok(!rich.unifiedResponse?.data?.length);
  if(variant!=="unified")assert.deepEqual(rich.submessages[0].tableMetadata.rows.map(r=>r.items),[input.headers,["A | B","ação","0"],["Ativado","Desativado","🌎"]]);
  else assert.equal(rich.submessages?.length||0,0);
 });
}
test("matrix reports local codec status for all representations",()=>{
 const r=matrix(fixture(),{baileys:sdk});assert.deepEqual(r.map(x=>x.variant),variants);assert.ok(r.every(x=>x.status==="encoded"));
});
for(const [name,value] of Object.entries({badRows:{...input,rows:[["a"]]},badCell:{...input,rows:[["a","b",{}]]},badTitle:{...input,title:"\u0000"},sparse:{...input,rows:[["a",,"c"]]},oversize:{...input,rows:[["x".repeat(241),"b","c"]]}})){
 test("reject "+name,()=>assert.throws(()=>buildModel(value,id)));
}
test("reject unknown variant and non-chat destination",()=>{
 assert.throws(()=>prepare(input,{variant:"invalid"}));assert.throws(()=>prepare(input,{chat:"123@newsletter"}));
});
test("matrix invalid input never claims client rendering",()=>{
 assert.ok(matrix({...input,rows:[]}).every(x=>x.status==="codec_not_verified"));
});
