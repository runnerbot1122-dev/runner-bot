"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {calculate}=require("../src/utils/safeArithmetic");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {resolveIntent}=require("../src/utils/aiSemanticRouter");
const {createAgent,buildGeminiTools}=require("../src/utils/aiFunctionCalling");
const chat="123@g.us",sender="333@s.whatsapp.net";
function context(text,id="one"){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"utility",prefix:"7",text,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}}};}
function fixture(){const calls=[],registry=createRegistry({loader:new Map(["calc","qrcode","conselho","motivacao"].map(n=>[n,{category:"member",execute(){}}])),runCommand:async c=>{calls.push(c);return {status:"completed"};}});return {registry,calls};}
test("bounded arithmetic preserves precedence, parentheses, decimals and unary signs",()=>{
 for(const [s,n] of [["2+3*4",14],["(2+3)*4",20],["-2 × (3 + 4)",-14],["12,5 ÷ 2",6.25],["1+-2",-1],[".5 + 1.5",2],["-0",0]])assert.equal(calculate(s),n);
});
test("arithmetic rejects non-grammar input, unsafe numbers and bounded depth",()=>{
 for(const s of ["1/0","2**3","1//2","1;2","process.exit()","2(3)","2 3","1.2.3","(3+4","3+4)","1e1000","1\n+2","(".repeat(30)+"1"+")".repeat(30),"1".repeat(241)])assert.throws(()=>calculate(s),undefined,s);
});
test("direct math and advice intents work without model requests",async()=>{
 const {registry,calls}=fixture();const agent=createAgent({registry,portablePlan:()=>assert.fail("no model"),botName:()=>"Bot Alpha"});
 for(const [i,text,command,args] of [[0,"Ei Bot Alpha, calcule (12+8)*3","calc",["(12+8)*3"]],[1,"Me dê um conselho","conselho",[]],[2,"Me motiva","motivacao",[]]]){
  const c=context(text,String(i));const r=await agent({ctx:c,messages:[],provider:"gemini",fallback:()=>assert.fail("no fallback")});assert.equal(r.toolDelivered,true);assert.equal(calls[i].command,command);assert.deepEqual(calls[i].args,args);
 }
 assert.equal(resolveIntent("Não calcule 2+2"),null);assert.equal(resolveIntent("calcule 2+2 e abra o menu"),null);
});
test("QR data is literal current request content and native schema does not expose destinations",async()=>{
 const {registry,calls}=fixture(),value="https://example.org/ProdutoA",c=context("gera um QR Code de "+value);
 const req={name:"generate_qr",arguments:{text:value}};
 assert.deepEqual(await registry.execute(c,req),{tool:"generate_qr",status:"completed"});assert.deepEqual(calls[0].args,[value]);assert.equal(calls[0].chat,chat);
 for(const args of [{text:"https://example.org/ProdutoB"},{text:value,chat:"other"},{text:""},{text:"x".repeat(501)}])await assert.rejects(registry.execute(c,{name:"generate_qr",arguments:args}),{code:"invalid_arguments"});
 assert.equal(calls.length,1);
 const schema=buildGeminiTools(registry.list(c));
 assert.equal(schema.find(x=>x.name==="generate_qr").parameters.properties.text.type,"STRING");
 assert.equal(schema.find(x=>x.name==="calculate").parameters.properties.expression.type,"STRING");
});
test("invalid calculation is rejected during plan validation, before native dispatch",async()=>{
 const {registry,calls}=fixture(),c=context("calcule 10/0");
 await assert.rejects(registry.execute(c,{name:"calculate",arguments:{expression:"10/0"}}),{code:"invalid_arguments"});assert.equal(calls.length,0);
});
