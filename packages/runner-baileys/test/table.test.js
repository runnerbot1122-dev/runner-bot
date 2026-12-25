"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {normalizeTable,createTableSender}=require("../index");
const input={title:"Runner",headers:["Campo","Valor"],rows:[["Status",true],["Contagem",0]]};
const normalized={title:"Runner",headers:["Campo","Valor"],rows:[["Status","Ativado"],["Contagem","0"]]};
const reviewedMock=submit=>({kind:"native_table",reviewed:true,submit});
test("normalizes bounded table without mutating source",()=>{
 assert.deepEqual(normalizeTable(input),normalized);
 assert.equal(input.rows[0][1],true);
});
test("ordinary sendMessage and interactive table helpers do not prove native support",async()=>{
 let sent=0;
 const socket={sendMessage:async()=>{sent++;},sendInteractiveTable:async()=>{sent++;},sendTable:async()=>{sent++;}};
 const s=createTableSender(socket,{approved:true});
 assert.equal(s.capabilities.nativeTableMethod,false);
 await assert.rejects(s.sendTable("123@s.whatsapp.net",input),{code:"NATIVE_TABLE_TRANSPORT_UNAVAILABLE"});
 assert.equal(sent,0);
});
test("unreviewed or text transport cannot be called",async()=>{
 let sent=0;
 for(const transport of [{kind:"native_table",reviewed:false,submit:async()=>{sent++;}},{kind:"text",reviewed:true,submit:async()=>{sent++;}}]){
  const s=createTableSender({}, {transport});
  await assert.rejects(s.sendTable("123@s.whatsapp.net",input),{code:"NATIVE_TABLE_TRANSPORT_UNAVAILABLE"});
 }
 assert.equal(sent,0);
});
test("reviewed mock receives only exact socket, chat and normalized table",async()=>{
 const calls=[],socket={};
 const s=createTableSender(socket,{transport:reviewedMock(async(...a)=>calls.push(a))});
 assert.deepEqual(await s.sendTable("123-456@g.us",input),{status:"submitted_unverified"});
 assert.deepEqual(calls,[[socket,"123-456@g.us",normalized]]);
 assert.equal(s.capabilities.rendering,"unverified");
});
test("invalid rows, sparse cells, protocol metadata and destinations rejected",async()=>{
 let sent=0;
 const s=createTableSender({},{transport:reviewedMock(async()=>{sent++;})});
 for(const bad of [{...input,rows:[["short"]]},{...input,rows:[Array(2)]},{...input,contextInfo:{}},{...input,rows:[["x","\u0000"]]}]){
  await assert.rejects(s.sendTable("123@s.whatsapp.net",bad));
 }
 await assert.rejects(s.sendTable("123@newsletter",input),{code:"INVALID_CHAT"});
 assert.equal(sent,0);
});
test("uncertain submission is not retried",async()=>{
 let sent=0;
 const s=createTableSender({},{transport:reviewedMock(async()=>{sent++;throw Error("uncertain");})});
 await assert.rejects(s.sendTable("123@s.whatsapp.net",input),/uncertain/);
 assert.equal(sent,1);
});
