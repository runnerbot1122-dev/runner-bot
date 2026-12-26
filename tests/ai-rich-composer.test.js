"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {compose,preference}=require("../src/utils/aiRichComposer");
const {parsePlan,fallbackText,createRichResponse}=require("../src/utils/aiRichResponse");
const opts={validate:parsePlan,flatten:fallbackText};
const option=label=>({label,description:"Descrição curta",answer:"Explicação de "+label});
const list={format:"list",text:"Escolha.",options:["A","B","C"].map(option)};
const four={...list,options:[...list.options,option("D")]};
function ctx(text){const sent=[];return {chat:"123-456@g.us",sender:"333@s.whatsapp.net",sessionId:"test",isOwner:true,isGroup:true,naturalOwnerVerified:true,text,message:{key:{id:"fixture",fromMe:false,remoteJid:"123-456@g.us",participant:"333@s.whatsapp.net"},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...args)=>sent.push(args)},sent};}
test("automatic composer chooses buttons for short choices, lists for longer or more numerous ones",()=>{
 assert.equal(compose(list,"Mostre opções de estudo",opts).plan.format,"quick");
 assert.equal(compose(four,"Mostre opções de estudo",opts).plan.format,"list");
 const long={...list,options:[{...list.options[0],description:"a".repeat(66)},...list.options.slice(1)]};
 assert.equal(compose(long,"Mostre opções de estudo",opts).plan.format,"list");
 assert.deepEqual(compose(list,"Mostre opções de estudo",opts).plan.options,list.options);
});
test("explicit formats take precedence, and overflow never drops options",()=>{
 assert.equal(compose(list,"Mostre opções de estudo em lista interativa.",opts).plan.format,"list");
 assert.equal(compose(list,"Mostre opções de estudo com botões.",opts).plan.format,"quick");
 const t=compose(four,"Mostre opções de estudo com botões.",opts);
 assert.equal(t.kind,"text");assert.match(t.text,/até três/);assert.match(t.text,/Explicação de D/);
 const direct=compose(list,"Mostre opções de estudo em texto.",opts);
 assert.equal(direct.kind,"text");assert.match(direct.text,/Explicação de C/);
 assert.equal(preference("Mostre opções de estudo sem botões"),null);
});
test("plain responses are preserved, invalid data never becomes transport",()=>{
 assert.deepEqual(compose({format:"text",text:"Não tenho informação suficiente."},"Mostre opções com botões",opts),{kind:"text",text:"Não tenho informação suficiente.",reason:"plain_answer"});
 assert.equal(compose({...list,command:"deploy"},"Mostre opções",opts),null);
 assert.equal(compose({...list,options:[{...list.options[0],recipient:"123@s.whatsapp.net"},list.options[1]]},"Mostre opções",opts),null);
});
test("carousels remain local capability cards; unrelated options are not fabricated as cards",()=>{
 const c={format:"carousel",text:"Recursos.",assets:["voice","pdf"]};
 assert.equal(compose(c,"Compare recursos em carrossel",opts).plan.format,"carousel");
 const l=compose(c,"Compare recursos em lista interativa",opts);
 assert.equal(l.plan.format,"list");assert.equal(l.plan.options.length,2);
 assert.match(l.plan.options[0].label,/voz/);
 const t=compose(list,"Compare projetos em carrossel",opts);
 assert.equal(t.kind,"text");assert.match(t.text,/Explicação de C/);
});
test("actual planner integrates one model call with deterministic final format",async()=>{
 let asks=0;const sent=[];
 const run=createRichResponse({ask:async()=>{asks++;return {text:JSON.stringify(list)};},deliver:async(_c,p)=>{sent.push(p);return true;}});
 const c=ctx("Me dê opções de estudo em lista interativa");
 assert.equal(await run(c),true);
 assert.equal(asks,1);assert.equal(sent[0].format,"list");
 const q=ctx("Me dê opções de estudo em texto");
 assert.equal(await run(q),true);assert.equal(asks,2);assert.equal(sent.length,1);
 assert.match(q.sent[0][1].text,/Explicação de C/);
});
