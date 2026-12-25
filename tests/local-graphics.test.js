"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {parseChart,parsePalette,renderChart,renderPalette,createGraphicsExecutor}=require("../src/utils/localGraphics");
const ctx=(args,send)=>({args,chat:"test@g.us",message:{key:{id:"fixture"}},prefix:"7",sock:{sendMessage:send}});
test("chart supports decimal comma, zero and preserves labels",()=>{
 assert.deepEqual(parseChart("Jan=10 | Fev=2,5 | Mar=0"),[{label:"Jan",value:10},{label:"Fev",value:2.5},{label:"Mar",value:0}]);
 for(const input of ["Jan=1","A=-1|B=2","A=1|a=2","A=1000001|B=1","<script>=1|B=2","A=1e9|B=2","A=1|B=NaN"])assert.throws(()=>parseChart(input),/invalid_input/);
});
test("palette normalizes HEX, generates shades, rejects arbitrary input",()=>{
 assert.deepEqual(parsePalette("#000000 #ffffff"),["#000000","#FFFFFF"]);
 const result=parsePalette("#3498db");assert.equal(result.length,5);assert.equal(result[2],"#3498DB");assert.ok(result.every(v=>/^#[0-9A-F]{6}$/.test(v)));
 assert.throws(()=>parsePalette("url(https://example.com)"),/invalid_input/);
});
test("valid graphics sends a single image and quoted message",async()=>{
 const sent=[];
 const run=createGraphicsExecutor({channel:()=>null,renderers:{chart:()=>Buffer.from("image")}});
 const c=ctx(["Jan=10","|","Fev=20"],async(...a)=>sent.push(a));
 assert.deepEqual(await run("chart",c),{ok:true,format:"image"});
 assert.equal(sent.length,1);assert.match(sent[0][1].caption,/Fev: 20/);assert.equal(sent[0][2].quoted,c.message);
});
test("render failure falls back once; network failure does not duplicate",async()=>{
 let sends=0;
 const fail=createGraphicsExecutor({channel:()=>null,renderers:{palette:()=>{throw Error("render");}},log:()=>{}});
 assert.deepEqual(await fail("palette",ctx(["#123456"],async(_chat,p)=>{sends++;assert.ok(p.text);assert.equal(p.image,undefined);})),{ok:true,format:"text"});
 const sendFail=createGraphicsExecutor({channel:()=>null,renderers:{palette:()=>Buffer.from("image")}});
 await assert.rejects(sendFail("palette",ctx(["#123456"],async()=>{sends++;throw Error("network");})),/network/);
 assert.equal(sends,2);
});
test("renderers produce actual PNGs when canvas is available",t=>{
 try{require("canvas");}catch{t.skip("canvas not installed");return;}
 for(const b of [renderChart(parseChart("Jan=1|Fev=2")),renderPalette(parsePalette("#3498DB"))]){
  assert.equal(b.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
  assert.ok(b.length<2*1024*1024);
 }
});
test("concurrent requests share one render slot",async()=>{
 let release;const gate=new Promise(r=>{release=r;});let calls=0;
 const run=createGraphicsExecutor({channel:()=>null,renderers:{chart:async()=>{calls++;await gate;return Buffer.from("image");},palette:()=>{calls++;return Buffer.from("image");}}});
 const first=run("chart",ctx(["A=1|B=2"],async()=>{}));
 try{const second=await run("palette",ctx(["#123456"],async(_chat,p)=>assert.match(p.text,/Outra imagem/)));assert.equal(second.ok,false);assert.equal(calls,1);}
 finally{release();await first;}
});

const channelFixture={forwardingScore:1,isForwarded:true,forwardedNewsletterMessageInfo:{newsletterJid:"123456@newsletter",serverMessageId:42,newsletterName:"Canal de teste",contentType:"UPDATE"}};
test("graphics uses configured channel for successful image and text fallback",async()=>{
 const sent=[];
 const run=createGraphicsExecutor({channel:()=>channelFixture,renderers:{chart:()=>Buffer.from("image"),palette:()=>{throw Error("render");}},log:()=>{}});
 const c=ctx(["A=1|B=2"],async(...a)=>sent.push(a));
 await run("chart",c);await run("palette",{...c,args:["#3498DB"]});
 assert.equal(sent.length,2);
 for(const a of sent){assert.deepEqual(a[1].contextInfo,channelFixture);assert.equal(a[2].quoted,c.message);}
});
