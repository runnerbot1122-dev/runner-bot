"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {parsePlan,createRichResponse,fallbackText}=require("../src/utils/aiRichResponse");
const {validateCarousel,renderArt,buildCarousel,verifyCarousel,sendRichCarousel}=require("../src/utils/aiRichCarousel");
const {createRichMenu}=require("../src/utils/aiRichMenu");
const {createMultimodalContext}=require("../src/utils/aiMultimodalContext");
const {proto}=require("@whiskeysockets/baileys");
const chat="123@g.us",sender="333@s.whatsapp.net",token="c".repeat(32);
const question="Mostre três projetos de Node.js em carrossel";
const plan={format:"carousel",text:"Escolha um projeto.",options:["Agenda","Quiz & desafios","Catálogo"].map(label=>({label,description:"Projeto para praticar",answer:"Comece com uma versão simples de "+label+"."}))};
function ctx(text=question,id="one"){const sent=[];return {chat,sender,sessionId:"generated-carousel",isOwner:true,isGroup:true,naturalOwnerVerified:true,text,message:{key:{id,fromMe:false,remoteJid:chat,participant:sender},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...a)=>{sent.push(a);return {key:{id:"reply"+sent.length,remoteJid:chat,fromMe:true}};}},sent};}
function input(){return {text:plan.text,cards:plan.options.map((o,i)=>{const id="option"+"abc"[i];return {asset:id,title:o.label,text:o.label+" — "+o.description,button:{id,label:o.label}};})};}
test("generated topic carousel uses strict option schema and requested format and count",async()=>{
 assert.deepEqual(parsePlan(JSON.stringify(plan)),plan);
 assert.match(fallbackText(plan),/Quiz & desafios: Comece/);
 for(const bad of [{...plan,assets:["voice","pdf"]},{...plan,options:[plan.options[0],plan.options[0]]},{...plan,options:[{...plan.options[0],label:"https://invalid.test"},plan.options[1]]},{...plan,options:[{...plan.options[0],id:"execute"},plan.options[1]]}])assert.equal(parsePlan(JSON.stringify(bad)),null);
 const c=ctx();let delivered=0;
 const run=createRichResponse({ask:async()=>({text:JSON.stringify(plan)}),deliver:async(_c,p)=>{delivered++;assert.deepEqual(p,plan);return true;}});
 assert.equal(await run(c,"gemini"),true);assert.equal(delivered,1);
});
test("generated carousel validates strict locally assigned card identities",()=>{
 const spec=input();assert.deepEqual(validateCarousel(spec),spec);
 for(const bad of [{...spec.cards[0],title:"http://bad.test"},{...spec.cards[0],path:"/tmp/test"},{...spec.cards[0],button:{id:"optionb",label:"Agenda"}},{...spec.cards[0],asset:"voice"}])assert.throws(()=>validateCarousel({...spec,cards:[bad,spec.cards[1]]}),/invalid_carousel/);
 const decoded=verifyCarousel(buildCarousel(spec,token,spec.cards.map(c=>({imageMessage:{url:"https://example.invalid/"+c.asset,directPath:"/"+c.asset}})),proto),proto.Message);
 assert.equal(decoded.interactiveMessage.carouselMessage.cards.length,3);
 assert.equal(JSON.parse(decoded.interactiveMessage.carouselMessage.cards[1].nativeFlowMessage.buttons[0].buttonParamsJson).id,"rich_menu|"+token+"|optionb");
});
test("generated artwork is local bounded JPEG and escapes XML text",async()=>{
 const sharp=require("sharp"),hashes=new Set();
 for(const [id,title] of [["optiona","<tag> & \"texto\""],["optionb","<tag> & \"texto\""],["optionc","Árvore e programação"]]){
  const bytes=await renderArt(id,title);assert.equal(bytes.subarray(0,2).toString("hex"),"ffd8");assert.ok(bytes.length<=256*1024);
  const meta=await sharp(bytes).metadata();assert.equal(meta.width,720);assert.equal(meta.height,405);hashes.add(require("node:crypto").createHash("sha256").update(bytes).digest("hex"));
 }
 assert.equal(hashes.size,3);
 await assert.rejects(renderArt("optiona","https://invalid.test"),/invalid_carousel/);
});
test("generated carousel selection is scoped, single use and binds selected answer context",async()=>{
 const owner=ctx(),store=createMultimodalContext();let event;
 const menu=createRichMenu({contextStore:store,getSettings:()=>({mode:"owner"}),sendCarousel:async(_c,input,opts)=>{event={input,token:opts.richToken};}});
 assert.equal(await menu.presentPlan(owner,plan),true);assert.deepEqual(event.input,input());
 const id="rich_menu|"+event.token+"|optionb";
 assert.equal(await menu.select({...owner,sessionId:"other"},id),false);assert.equal(await menu.select(owner,"rich_menu|"+event.token+"|optione"),false);
 assert.equal(await menu.select(owner,id),true);assert.equal(owner.sent.length,1);assert.equal(owner.sent[0][1].text,plan.options[1].answer);
 assert.equal(await menu.select(owner,id),false);
 assert.match(store.begin(owner).history.at(-1).query,/Quiz & desafios/);
});
test("generated carousel pre-relay failure falls back once; uncertain relay never duplicates",async()=>{
 const c=ctx();let submissions=0;
 const fallback=createRichMenu({getSettings:()=>({mode:"owner"}),sendCarousel:async()=>{submissions++;throw Error("preparation");}});
 assert.equal(await fallback.presentPlan(c,plan),true);assert.equal(c.sent.length,1);assert.match(c.sent[0][1].text,/Catálogo/);
 const uncertain=createRichMenu({getSettings:()=>({mode:"owner"}),sendCarousel:async()=>{submissions++;throw Object.assign(Error("unknown"),{code:"ai_reply_submission_uncertain"});}});
 assert.equal(await uncertain.presentPlan(c,plan),true);assert.equal(c.sent.length,1);assert.equal(submissions,2);
});
