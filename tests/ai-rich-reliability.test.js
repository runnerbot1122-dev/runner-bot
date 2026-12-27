"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createRichResponse,parsePlan,requestedShape}=require("../src/utils/aiRichResponse");
const {createRichMenu}=require("../src/utils/aiRichMenu");
const {createMultimodalContext}=require("../src/utils/aiMultimodalContext");
const {outputSettings,completeText}=require("../src/utils/aiProviders");
const {createTextDelivery}=require("../src/utils/aiTextReplyDelivery");
const chat="123@g.us",sender="333@s.whatsapp.net";
const question="Me dê cinco opções de estudo em lista interativa";
function ctx(text=question,id="one"){
 const sent=[];return {chat,sender,sessionId:"rich-review",isOwner:true,isGroup:true,naturalOwnerVerified:true,text,message:{key:{id,fromMe:false,remoteJid:chat,participant:sender},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...a)=>{sent.push(a);return {key:{id:"reply"+sent.length,remoteJid:chat,fromMe:true}};}},sent};
}
const options=["A","B","C","D","E"].map(label=>({label,description:"Estudo",answer:"Pratique "+label}));
const full={format:"list",text:"Escolha",options};
const sendText=createTextDelivery({channel:()=>null});
test("structured output has a separate complete response budget",()=>{
 assert.deepEqual(outputSettings({profile:"structured"}),{tokens:2048,chars:8000});
 assert.equal(completeText("x".repeat(5000),"gemini","STOP",{profile:"structured"}).length,5000);
 assert.throws(()=>completeText("x","gemini","MAX_TOKENS",{profile:"structured"}),{code:"incomplete_response"});
 assert.throws(()=>completeText("x".repeat(8001),"openrouter","stop",{profile:"structured"}),{code:"output_limit"});
});
test("explicit count and format are repaired once without sending raw failed output",async()=>{
 const owner=ctx(),calls=[],delivered=[];
 const run=createRichResponse({sendText,ask:async(m,p)=>{calls.push({m,p});if(calls.length===1)return {provider:"gemini",text:JSON.stringify({format:"quick",text:"private fixture",options:options.slice(0,2)})};assert.equal(p,"openrouter");assert.match(m[0].content,/quantidade: 5/);assert.ok(!JSON.stringify(m).includes("private fixture"));return {provider:p,text:"\x60\x60\x60json\n"+JSON.stringify(full)+"\n\x60\x60\x60"};},deliver:async(_c,plan)=>{delivered.push(plan);return true;}});
 assert.deepEqual(requestedShape(question),{format:"list",count:5});
 assert.equal(await run(owner,"gemini"),true);assert.equal(calls.length,2);assert.deepEqual(delivered,[full]);assert.equal(owner.sent.length,0);
 assert.equal(parsePlan("\x60\x60\x60json\n"+JSON.stringify({...full,command:"unexpected"})+"\n\x60\x60\x60"),null);
});
test("declined native menu falls back to useful text exactly once",async()=>{
 const owner=ctx();const run=createRichResponse({sendText,ask:async()=>({text:JSON.stringify(full)}),deliver:async()=>false});
 assert.equal(await run(owner,"gemini"),true);assert.equal(owner.sent.length,1);assert.match(owner.sent[0][1].text,/E: Pratique E/);
});
test("uncertain relay is not resent; scoped selection remains usable and binds exact delivered reply",async()=>{
 const owner=ctx(),store=createMultimodalContext();let token;
 const menu=createRichMenu({contextStore:store,getSettings:()=>({mode:"owner"}),sendText,sendMenu:async(_c,_p,o)=>{token=o.richToken;throw Object.assign(Error("fixture"),{code:"ai_reply_submission_uncertain"});}});
 assert.equal(await menu.presentPlan(owner,full),true);assert.equal(owner.sent.length,0);
 assert.equal(await menu.select({...owner,sessionId:"other"},"rich_menu|"+token+"|optione"),false);
 assert.equal(await menu.select(owner,"rich_menu|"+token+"|optione"),true);assert.equal(owner.sent.length,1);
 const follow=ctx("explique isso","two");follow.message.message={extendedTextMessage:{text:follow.text,contextInfo:{stanzaId:"reply1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"Pratique E"}}}};
 const task=store.begin(follow);assert.equal(task.referenced.kind,"selection");assert.equal(task.referenced.answer,"Pratique E");
 assert.equal(await menu.select(owner,"rich_menu|"+token+"|optione"),false);
});
test("real native quick menu transport reports uncertain relay and no second submission",async()=>{
 const owner=ctx("menu rápido");let relays=0;
 owner.sock.relayMessage=async()=>{relays++;throw Error("fixture");};
 const menu=createRichMenu({getSettings:()=>({mode:"owner"}),sendText});
 assert.equal(await menu.open(owner),true);assert.equal(relays,1);assert.equal(owner.sent.length,0);
});
