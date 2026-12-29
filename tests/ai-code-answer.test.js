"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {outputSettings,completeText}=require("../src/utils/aiProviders");
const {wantsCode,answerCode,deliverCode}=require("../src/utils/aiCodeAnswer");
const {createMultimodalContext,serializeHistory,serializeReferencedHistory}=require("../src/utils/aiMultimodalContext");
const chat="123@g.us",sender="333@s.whatsapp.net";
function ctx(text,id="one"){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"code",prefix:"7",text,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}}};}
test("code response profile is larger and both profiles detect explicit truncation",()=>{
 assert.deepEqual(outputSettings(),{tokens:700,chars:4000});
 assert.deepEqual(outputSettings({profile:"code"}),{tokens:4096,chars:12000});
 const text="x".repeat(9000);
 assert.equal(completeText(text,"gemini","STOP",{profile:"code"}),text);
 assert.equal(completeText(text,"openrouter","stop",{profile:"code"}),text);
 assert.equal(completeText(text,"claude","end_turn",{profile:"code"}),text);
 for(const [p,reason] of [["gemini","MAX_TOKENS"],["openrouter","length"],["nvidia",undefined],["claude","max_tokens"]])assert.throws(()=>completeText(text,p,reason,{profile:"code"}),{code:"incomplete_response"});
 assert.throws(()=>completeText("x".repeat(12001),"gemini","STOP",{profile:"code"}),{code:"output_limit"});
 assert.throws(()=>completeText(text,"gemini","MAX_TOKENS"),{code:"incomplete_response"});
 assert.throws(()=>completeText(text,"gemini","STOP"),{code:"output_limit"});
 assert.equal(completeText("resposta curta","gemini",undefined),"resposta curta");
});
test("explicit generation uses code profile and no tools; ordinary or developer requests retain existing routing",async()=>{
 const c=ctx("crie um site em HTML"),text="x".repeat(9000);
 assert.equal(wantsCode(c),true);
 for(const request of ["qual é o HTML?","crie um comando chamado teste para responder","execute o código","não crie um site"])assert.equal(wantsCode(ctx(request)),false);
 assert.equal(wantsCode({...c,naturalOwnerVerified:false}),false);
 const result=await answerCode(c,null,"gemini",{system:()=>"persona",ask:async(p,m,f,o)=>{assert.equal(p,"gemini");assert.deepEqual(f,["openrouter","nvidia"]);assert.deepEqual(o,{profile:"code"});assert.equal(JSON.parse(m[1].content).pedido_atual,c.text);return {text};}});
 assert.equal(result.text,text);
});
test("long source is sent once as inert UTF-8 document without cutting characters",async()=>{
 const c=ctx("crie um site"),sent=[],text="á".repeat(5000)+" final";
 c.sock.sendMessage=async(...a)=>{sent.push(a);return {key:{id:"code1",fromMe:true,remoteJid:chat}};};
 await deliverCode(c,text,{channel:()=>null});
 assert.equal(sent.length,1);assert.equal(sent[0][0],chat);assert.equal(sent[0][1].document.toString("utf8"),text);assert.equal(sent[0][1].fileName,"codigo.txt");assert.equal(sent[0][1].mimetype,"text/plain");
 assert.equal(sent[0][2].quoted,c.message);
 c.sock.sendMessage=async()=>{sent.push("failed");throw Error("uncertain");};
 await assert.rejects(deliverCode(c,text,{channel:()=>null}),{code:"ai_reply_submission_uncertain"});assert.equal(sent.length,2);
});
test("short code retains ordinary branded text delivery",async()=>{
 const c=ctx("crie um site");let calls=0;
 await deliverCode(c,"<html></html>",{sendText:async(context,payload)=>{calls++;assert.equal(context,c);assert.equal(payload.text,"<html></html>");}});assert.equal(calls,1);
});
test("exact code document reference preserves complete answer for later text or voice review",async()=>{
 const store=createMultimodalContext(),c=ctx("crie um site"),text="x".repeat(8500)+" FINAL";
 store.complete(store.begin(c),"code",c.text,text,{key:{id:"code1",fromMe:true,remoteJid:chat}});
 const q=ctx("melhore esse código","two");
 q.message.message={extendedTextMessage:{text:q.text,contextInfo:{stanzaId:"code1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{documentMessage:{fileName:"codigo.txt"}}}}};
 const task=store.begin(q);assert.equal(task.referenced.answer,text);assert.equal(JSON.parse(serializeReferencedHistory(task)).resposta,text);assert.ok(!serializeHistory(task.history).includes(" FINAL"));assert.equal(wantsCode(q,task),true);
 await answerCode(q,task,"openrouter",{system:()=>"persona",ask:async(p,m)=>{assert.equal(JSON.parse(m[1].content).referencia,text);return {text:"revisado"};}});
 assert.equal(store.begin({...q,sessionId:"other"}).referenced,null);
});

test("a concise revision can reuse the immediately preceding delivered code without a quote",async()=>{
 const store=createMultimodalContext(),c=ctx("crie um site"),text="x".repeat(8500)+" FINAL";
 store.complete(store.begin(c),"code",c.text,text,{key:{id:"code1",fromMe:true,remoteJid:chat}});
 const next=ctx("melhore esse site","two"),task=store.begin(next);
 assert.equal(wantsCode(next,task),true);
 await answerCode(next,task,"gemini",{system:()=>"persona",ask:async(p,m)=>{assert.equal(JSON.parse(m[1].content).referencia,text);return {text:"revisado"};}});
 const {sourceReference}=require("../src/utils/aiCodeAnswer");
 const continuation=ctx("prossiga","three");
 assert.equal(wantsCode(continuation,store.begin(continuation)),true);
 const unrelated=ctx("crie um programa python","four");
 assert.equal(sourceReference(unrelated,store.begin(unrelated)),"");
 const stale=ctx("melhore esse site","five");
 stale.message.message={extendedTextMessage:{text:stale.text,contextInfo:{stanzaId:"UNKNOWN",participant:"555@s.whatsapp.net",remoteJid:chat}}};
 assert.equal(sourceReference(stale,store.begin(stale)),"");
 store.complete(store.begin(next),"text","outro assunto","resposta");
 assert.equal(sourceReference(next,store.begin(next)),"");
});
test("local speech revision sends full reference with code output profile, not the command planner",async()=>{
 const {answerLocalVoice}=require("../src/utils/aiLocalVoiceReply");
 const c=ctx("","audio1"),store=createMultimodalContext(),text="x".repeat(8500)+" FINAL";
 store.complete(store.begin(c),"code","crie um site",text,{key:{id:"code1",fromMe:true,remoteJid:chat}});
 c.message.message={audioMessage:{ptt:true,contextInfo:{stanzaId:"code1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"<html>partial</html>"}}}};
 const task=store.begin(c);
 const result=await answerLocalVoice(c,"melhore esse site",task,"gemini",{system:()=>"persona",ask:async(p,m,f,o)=>{assert.deepEqual(o,{profile:"code"});assert.equal(JSON.parse(m[1].content).referencia,text);return {text:"y".repeat(8000)};}});
 assert.equal(result.kind,"code");assert.equal(result.text.length,8000);
 const review=await answerLocalVoice(c,"esse site ficou bom?",task,"gemini",{system:()=>"persona",ask:async(p,m,f,o)=>{assert.equal(o,undefined);const payload=JSON.parse(m[1].content);assert.equal(payload.contexto_citado,"");assert.equal(JSON.parse(payload.contexto_recente).resposta,text);return {text:"Avaliação"};}});
 assert.equal(review.text,"Avaliação");
});

test("explicit code creation quoted against a non-code bot message stays on the full code route",async()=>{
 const c=ctx("crie um site de barbearia com planos, pode criar tudo apartir da sua vontade em html");
 c.message.message={extendedTextMessage:{text:c.text,contextInfo:{stanzaId:"OLD",participant:"555@s.whatsapp.net",quotedMessage:{conversation:"O que você quer que eu faça?"}}}};
 assert.equal(wantsCode(c,null),true);
 await answerCode(c,null,"gemini",{system:()=>"persona",ask:async(p,m,f,o)=>{
  assert.equal(o.profile,"code");assert.equal(JSON.parse(m[1].content).pedido_atual,c.text);assert.equal(JSON.parse(m[1].content).referencia,"");
  return {text:"<!doctype html><html><body>Barbearia</body></html>"};
 }});
 assert.equal(wantsCode({...c,naturalOwnerVerified:false},null),false);
 assert.equal(wantsCode({...c,text:"crie um site diferente"},null),false);
 c.message.message.extendedTextMessage.contextInfo.expiration=60;
 assert.equal(wantsCode(c,null),false);
});
test("code generation retries once with a compact complete deliverable only on output limits",async()=>{
 const c=ctx("crie um site em html");let attempts=0;
 const response=await answerCode(c,null,"gemini",{system:()=>"persona",ask:async(p,m,f,o)=>{
  assert.equal(o.profile,"code");
  if(++attempts===1)throw Object.assign(Error("limit"),{code:"incomplete_response",finishLimited:true});
  assert.match(m[0].content,/versão mínima funcional/);return {text:"<html>ok</html>"};
 }});
 assert.equal(attempts,2);assert.equal(response.text,"<html>ok</html>");
 for(const error of [{code:"unauthorized"},{code:"incomplete_response",finishLimited:false}]){
  attempts=0;await assert.rejects(answerCode(c,null,"gemini",{system:()=>"persona",ask:async()=>{attempts++;throw Object.assign(Error("fixture"),error);}}));assert.equal(attempts,1);
 }
});
test("local recovery does not expose provider errors, promise execution, or replay uncertain sends",()=>{
 const {recoveryText,failureCodes}=require("../src/utils/aiResponseRecovery");
 const error=Object.assign(Error("secret fixture"),{code:"not_configured",attempts:[{code:"rate_limit"},{code:"secret-value"}]});
 assert.deepEqual(failureCodes(error),["rate_limit","internal_error","not_configured"]);
 const response=recoveryText(error,{kind:"code",question:"crie um site de barbearia em HTML"});
 assert.match(response,/HTML e CSS/);assert.doesNotMatch(response,/secret|Tenta de novo mais tarde/);
 assert.equal(recoveryText({code:"ai_reply_submission_uncertain"}),null);
});
