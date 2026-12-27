"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {mediaQuestion}=require("../src/utils/aiMultimodalIntent");
const {selectImage}=require("../src/utils/aiVision");
const {selectAudio}=require("../src/utils/aiAudio");
const {selectDocument,documentCaption}=require("../src/utils/aiDocument");
const {selectVideo}=require("../src/utils/aiVideo");
const {mediaHistory}=require("../src/utils/aiMultimodalContext");
const chat="123-456@g.us",sender="333@s.whatsapp.net";
function ctx(text,content,extra={}){
 return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"synthetic",text,message:{key:{id:"request",remoteJid:chat,participant:sender,fromMe:false},message:content},...extra};
}
function quote(content,participant=sender){return {extendedTextMessage:{contextInfo:{stanzaId:"quoted",participant,remoteJid:chat,quotedMessage:content}}};}
test("natural questions are recognized without requiring analysis keywords",()=>{
 for(const s of ["Runner oq ta errado aqui?","como resolvo isso?","me ajuda com isso","tá certo?","qual a diferença?","compare com o anterior","tem algum erro aqui?","o que vc acha disso?"])assert.equal(mediaQuestion(s),true,s);
 for(const s of ["oi","bom dia","manda uma figurinha","7kick","", "x".repeat(1201)])assert.equal(mediaQuestion(s),false,s);
});
test("ordinary media selection remains owner-scoped for all four modalities",()=>{
 for(const [key,select,mime] of [["imageMessage",selectImage,"image/jpeg"],["audioMessage",selectAudio,"audio/ogg"],["documentMessage",selectDocument,"application/pdf"],["videoMessage",selectVideo,"video/mp4"]]){
  const node={mimetype:mime,caption:"como resolvo isso?"},content={[key]:node};
  assert.equal(select(ctx("como resolvo isso?",quote(content))),node,key);
  assert.equal(select(ctx("oi",quote(content))),null,key);
  assert.equal(select(ctx("como resolvo isso?",quote(content,"444@s.whatsapp.net"))),null,key);
  assert.equal(select(ctx("como resolvo isso?",quote({viewOnceMessageV2:{message:content}}))),null,key);
  assert.equal(select(ctx("como resolvo isso?",quote(content),{naturalOwnerVerified:false})),null,key);
 }
 assert.equal(documentCaption({documentMessage:{mimetype:"application/pdf",caption:"Runner me ajuda com isso"}}),"Runner me ajuda com isso");
});
test("cross-modal context is bounded text, only on explicit references to earlier items",()=>{
 const task={history:[{kind:"document",query:"resuma",answer:"Resumo entregue: erro de configuração."},{kind:"image",query:"analise",answer:"Captura contém um aviso."}]};
 assert.match(mediaHistory(task,"compare com o anterior"),/Resumo entregue/);
 assert.equal(mediaHistory(task,"como resolvo isso?"),"");
 assert.equal(mediaHistory(task,"Descreva uma paisagem"),"");
 assert.equal(mediaHistory(null,"compare com o anterior"),"");
});
test("Gemini vision receives contextual descriptions and actual JPEG, not tools or previous media",async()=>{
 const {askGeminiImage}=require("../src/utils/aiProviders");
 const old=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="synthetic-key";
 try{
  const jpeg=await require("sharp")({create:{width:4,height:4,channels:3,background:"white"}}).jpeg().toBuffer();
  const r=await askGeminiImage("compare com o anterior",jpeg,{history:"Descrição entregue: aviso anterior.",requestImage:async config=>{
   const parts=config.data.contents[0].parts;
   assert.equal(parts.length,3);assert.match(parts[0].text,/aviso anterior/);assert.equal(parts[1].text,"compare com o anterior");
   assert.deepEqual(Buffer.from(parts[2].inlineData.data,"base64"),jpeg);assert.equal(config.data.tools,undefined);
   return {candidates:[{content:{parts:[{text:"Resposta contextual."}]}}]};
  }});
  assert.equal(r.text,"Resposta contextual.");
 }finally{if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;}
});
