"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {normalizeTable,createTableSender}=require("../index");
const input={title:"Runner",headers:["Campo","Valor"],rows:[["Status",true],["Contagem",0]]};
const normalized={title:"Runner",headers:["Campo","Valor"],rows:[["Status","Ativado"],["Contagem","0"]]};
test("normalizes bounded table without mutating source",()=>{
 assert.deepEqual(normalizeTable(input),normalized);
 assert.equal(input.rows[0][1],true);
});
test("unsupported SDK is explicit, never sends image or text as native table",async()=>{
 let sent=0;
 const s=createTableSender({sendMessage:async()=>{sent++;}},{approved:true});
 assert.equal(s.capabilities.nativeTableMethod,false);
 await assert.rejects(s.sendTable("123@s.whatsapp.net",input),{code:"NATIVE_TABLE_TRANSPORT_UNAVAILABLE"});
 assert.equal(sent,0);
});
test("an unreviewed method cannot be called",async()=>{
 let sent=0;
 const s=createTableSender({sendInteractiveTable:async()=>{sent++;}});
 await assert.rejects(s.sendTable("123@s.whatsapp.net",input),{code:"NATIVE_TABLE_TRANSPORT_UNAVAILABLE"});
 assert.equal(sent,0);
});
test("approved method receives only normalized table and exact chat",async()=>{
 const calls=[];
 const socket={async sendInteractiveTable(...args){assert.equal(this,socket);calls.push(args);}};
 const s=createTableSender(socket,{approved:true});
 assert.deepEqual(await s.sendTable("123-456@g.us",input),{status:"submitted_unverified"});
 assert.deepEqual(calls,[["123-456@g.us",normalized]]);
});
test("invalid rows, sparse cells, protocol metadata and destinations rejected",async()=>{
 let sent=0;
 const s=createTableSender({sendInteractiveTable:async()=>{sent++;}},{approved:true});
 for(const bad of [{...input,rows:[["short"]]},{...input,rows:[Array(2)]},{...input,contextInfo:{}},{...input,rows:[["x","\u0000"]]}]){
  await assert.rejects(s.sendTable("123@s.whatsapp.net",bad));
 }
 await assert.rejects(s.sendTable("123@newsletter",input),{code:"INVALID_CHAT"});
 assert.equal(sent,0);
});
test("uncertain submission is not retried",async()=>{
 let sent=0;
 const s=createTableSender({sendInteractiveTable:async()=>{sent++;throw Error("uncertain");}},{approved:true});
 await assert.rejects(s.sendTable("123@s.whatsapp.net",input),/uncertain/);
 assert.equal(sent,1);
});
