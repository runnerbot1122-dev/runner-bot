"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {answerLocalVoice}=require("../src/utils/aiLocalVoiceReply");
const {createMultimodalContext}=require("../src/utils/aiMultimodalContext");
function owner(){
 const chat="123-456@g.us",sender="333@s.whatsapp.net";
 return {chat,sender,sessionId:"fixture",isOwner:true,naturalOwnerVerified:true,isGroup:true,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id:"voice-fixture",fromMe:false,remoteJid:chat,participant:sender},message:{audioMessage:{ptt:true}}}};
}
test("spoken missing-media reference gets a local re-upload response rather than an invented analysis",async()=>{
 const ctx=owner(),store=createMultimodalContext(),task=store.begin(ctx);
 const result=await answerLocalVoice(ctx,"Qual era o conteúdo dessa imagem?",{...task,unresolvedOwnQuote:true},"gemini",{ask:()=>assert.fail("missing media cannot reach model"),system:()=>"Fixture"});
 assert.equal(result.provider,"local");
 assert.match(result.text,/Reenvia o arquivo/);
});
test("explicit new spoken topic excludes unrelated previous media while ordinary continuations retain context",async()=>{
 const ctx=owner(),store=createMultimodalContext();
 store.complete(store.begin(ctx),"image","Analise","Descrição anterior sem relação",{key:{id:"OLD_IMG",remoteJid:ctx.chat,fromMe:true}});
 const task=store.begin(ctx);
 for(const question of ["Mudando de assunto, o que é JavaScript?","Outro assunto: o que é JavaScript?","Mudei de assunto. O que é JavaScript?"]){
  const result=await answerLocalVoice(ctx,question,task,"gemini",{system:()=>"Fixture",ask:async(_p,m)=>{
   const payload=JSON.parse(m[1].content);
   assert.equal(payload.contexto_recente,"");
   assert.equal(payload.pergunta_falada,question);
   return {text:"Resposta independente"};
  }});
  assert.equal(result.text,"Resposta independente");
 }
 await answerLocalVoice(ctx,"prossiga",task,"gemini",{system:()=>"Fixture",ask:async(_p,m)=>{
  assert.match(JSON.parse(m[1].content).contexto_recente,/Descrição anterior/);
  return {text:"Continuação"};
 }});
});
