"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {planWithTextProvider,parsePlan}=require("../src/utils/aiPortableAgent");
const {recognizesRich,requestedShape}=require("../src/utils/aiRichResponse");
const {createDelivery}=require("../src/utils/aiProgressiveDelivery");
const {createMultimodalContext,answerFollowup,serializeReferencedHistory}=require("../src/utils/aiMultimodalContext");
const chat="123@g.us",sender="333@s.whatsapp.net",key={id:"answer1",remoteJid:chat,fromMe:true};
function ctx(text="oi"){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"continuity",text,message:{key:{id:"request",remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async()=>({key})}};}
test("portable planner uses complete structured profile and preserves bounded ordinary answers",async()=>{
 const result=await planWithTextProvider({messages:[{role:"user",content:"oi"}],declarations:[],provider:"gemini"},{ask:async(_p,_m,_f,o)=>{assert.deepEqual(o,{profile:"structured"});return {provider:"gemini",text:JSON.stringify({answer:"x".repeat(3900)})};}});
 assert.equal(result.answer.length,3900);assert.equal(parsePlan(JSON.stringify({answer:"x".repeat(4001)})),null);
});
test("rich intent supports natural address and polite infinitives while keeping requested count",()=>{
 const prompt="Ei Bot Alpha, pode me mostrar cinco opções de estudo em lista interativa?";
 assert.equal(recognizesRich(prompt,"Bot Alpha"),true);
 assert.deepEqual(requestedShape(prompt,"Bot Alpha"),{format:"list",count:5});
 assert.equal(recognizesRich("Não me mostre opções de estudo","Bot Alpha"),false);
});
test("progressive and atomic delivery expose only the original verified response key",async()=>{
 const run=createDelivery({channel:()=>null,wait:async()=>{},log:()=>{}});
 const c=ctx();assert.deepEqual((await run(c,"Olá")).key,key);
 assert.deepEqual((await run(c,("Uma resposta completa para o usuário. ").repeat(20))).key,key);
 c.sock.sendMessage=async()=>({key:{...key,remoteJid:"other@g.us"}});
 assert.equal((await run(c,"Olá")).key,undefined);
});
test("ordinary text responses retain exact delivered context, even with stripped or untrusted quote payload",async()=>{
 const store=createMultimodalContext(),c=ctx(),answer="x".repeat(3500)+" FINAL";
 store.complete(store.begin(c),"text","explique",answer,{key});
 const q=ctx("explique melhor");q.message.message={extendedTextMessage:{text:q.text,contextInfo:{stanzaId:key.id,participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"untrusted fixture"}}}};
 const task=store.begin(q);assert.equal(task.referenced.answer,answer);assert.equal(JSON.parse(serializeReferencedHistory(task)).resposta,answer);
 await answerFollowup(task,q.text,{ask:async m=>{assert.match(m[1].content,/ FINAL/);assert.doesNotMatch(m[1].content,/untrusted fixture/);return {text:"explicação"};}});
 assert.equal(store.begin({...q,sessionId:"other"}).referenced,null);
});
