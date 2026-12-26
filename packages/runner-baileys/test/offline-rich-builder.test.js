"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createOfflineRichBuilder}=require("../offline-rich-builder");
const fixture={title:"Teste",headers:["A","B"],rows:[[1,true],["Dois","Não"]]};
const codec={fromObject:v=>v,encode:v=>({finish:()=>Buffer.from(JSON.stringify(v))}),decode:v=>JSON.parse(Buffer.from(v).toString("utf8"))};
const parse=async({message})=>({blocks:message.richResponseMessage.blocks});
const build=async({blocks})=>({richResponseMessage:{blocks}});
test("normalized input preserves header, cells and order; no sendable output",async()=>{
 const b=createOfflineRichBuilder({build,parse,codec});
 assert.equal(b.mode,"offline_only");
 const r=await b.prepare(fixture);
 assert.equal(r.status,"offline_verified");assert.equal(r.clientRendering,"unverified");
 assert.deepEqual([r.blocks,r.rows,r.columns],[3,3,2]);
 assert.equal(Object.hasOwn(r,"message"),false);assert.equal(Object.hasOwn(b,"send"),false);
});
test("invalid dimensions rejected before builder is called",async()=>{
 let count=0;const b=createOfflineRichBuilder({build:async v=>{count++;return build(v);},parse,codec});
 await assert.rejects(b.prepare({...fixture,rows:[["only one"]]}),{code:"INVALID_TABLE_DIMENSIONS"});
 assert.equal(count,0);
});
test("content loss and extra transport container fail closed",async()=>{
 const corrupt=createOfflineRichBuilder({build,parse,codec:{...codec,decode:v=>{const m=codec.decode(v);m.richResponseMessage.blocks[1].rows[1].cells.pop();return m;}}});
 await assert.rejects(corrupt.prepare(fixture),{code:"RICH_CONTENT_MISMATCH"});
 const extra=createOfflineRichBuilder({build:async v=>({...await build(v),conversation:"unexpected"}),parse,codec});
 await assert.rejects(extra.prepare(fixture),{code:"INVALID_RICH_CONTAINER"});
});
