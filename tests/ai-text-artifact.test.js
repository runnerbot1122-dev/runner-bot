"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {intent,requestFor,answerArtifact,deliverArtifact}=require("../src/utils/aiTextArtifact");
const {createMultimodalContext,serializeReferencedHistory,answerFollowup}=require("../src/utils/aiMultimodalContext");
const {outputSettings,completeText}=require("../src/utils/aiProviders");
const {answerLocalVoice}=require("../src/utils/aiLocalVoiceReply");
const chat="123@g.us",sender="333@s.whatsapp.net",key={id:"doc1",fromMe:true,remoteJid:chat};
function ctx(text,id="one"){const sent=[];return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"artifact",text,message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...a)=>{sent.push(a);return {key};}},sent};}
test("explicit text artifact generation and export recognize both formats",()=>{
 assert.deepEqual(intent("Crie um resumo em um arquivo TXT"),{mode:"generate",format:"txt"});
 assert.deepEqual(intent("Gere um documento Markdown sobre Node.js"),{mode:"generate",format:"md"});
 assert.deepEqual(intent("Transforme essa resposta em arquivo Markdown"),{mode:"export",format:"md"});
 for(const s of ["O que é TXT?","crie um arquivo PDF","crie um comando em arquivo TXT","não crie um arquivo TXT","gere um arquivo TXT e um arquivo Markdown"])assert.equal(intent(s),null);
 assert.equal(requestFor({...ctx("gere um arquivo TXT"),naturalOwnerVerified:false},"gere um arquivo TXT"),null);
});
test("document profile rejects truncated output and sends complete UTF-8 bytes with fixed filename",async()=>{
 const c=ctx("Crie um guia em arquivo Markdown"),text="# Guia\n"+"á".repeat(7000);
 assert.deepEqual(outputSettings({profile:"document"}),{tokens:4096,chars:12000});
 assert.throws(()=>completeText(text,"gemini","MAX_TOKENS",{profile:"document"}),{code:"incomplete_response"});
 const result=await answerArtifact(c,c.text,null,"gemini",{ask:async(p,m,f,o)=>{assert.deepEqual(o,{profile:"document"});assert.equal(JSON.parse(m[1].content).formato,"md");return {text};}});
 assert.equal(result.kind,"artifact");
 await deliverArtifact(c,{...result,filename:"ignored.exe"},{channel:()=>null});
 assert.equal(c.sent.length,1);assert.equal(c.sent[0][1].document.toString("utf8"),text);assert.equal(c.sent[0][1].fileName,"documento.md");assert.equal(c.sent[0][1].mimetype,"text/plain");
 await assert.rejects(deliverArtifact(c,{...result,format:"exe"}),{code:"artifact_invalid"});
});
test("export uses confirmed exact content without calling any model and rejects stale scope",async()=>{
 const store=createMultimodalContext(),c=ctx("gere um código"),text="x".repeat(8500)+" FINAL";
 store.complete(store.begin(c),"code",c.text,text,{key});
 const q=ctx("Transforme essa resposta em arquivo TXT","two");
 q.message.message={extendedTextMessage:{text:q.text,contextInfo:{stanzaId:"doc1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"wrong"}}}};
 const options={ask:()=>assert.fail("export is local")};
 assert.deepEqual(await answerArtifact(q,q.text,store.begin(q),"gemini",options),{kind:"artifact",format:"txt",text});
 const other={...q,sessionId:"other"};
 assert.equal((await answerArtifact(other,q.text,store.begin(other),"gemini",options)).kind,"text");
 const unquoted=ctx("Envie o código anterior em arquivo TXT","three");
 assert.equal((await answerArtifact(unquoted,unquoted.text,store.begin(unquoted),"gemini",options)).text,text);
});
test("document reference retains all content for exact review and local voice export",async()=>{
 const store=createMultimodalContext(),c=ctx("gere um documento"),text="x".repeat(9000)+" FINAL";
 store.complete(store.begin(c),"artifact",c.text,text,{key});
 const q=ctx("","two");
 q.message.message={audioMessage:{ptt:true,contextInfo:{stanzaId:"doc1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{documentMessage:{fileName:"documento.txt"}}}}};
 const task=store.begin(q);
 assert.equal(JSON.parse(serializeReferencedHistory(task)).resposta,text);
 const result=await answerLocalVoice(q,"Transforme esse documento em arquivo Markdown",task,"gemini",{ask:()=>assert.fail("export is local")});
 assert.deepEqual(result,{kind:"artifact",format:"md",text});
 await answerFollowup(task,"explique o final",{ask:async messages=>{assert.match(messages[1].content,/ FINAL/);return {text:"ok"};}});
});
test("uncertain document submission never retries",async()=>{
 const c=ctx("gere um arquivo TXT");let calls=0;
 c.sock.sendMessage=async()=>{calls++;throw Error("unknown");};
 await assert.rejects(deliverArtifact(c,{kind:"artifact",format:"txt",text:"conteúdo"},{channel:()=>null}),{code:"ai_reply_submission_uncertain"});assert.equal(calls,1);
});
