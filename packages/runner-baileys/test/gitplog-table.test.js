"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createGitplogTableAdapter,credit}=require("../gitplog-table");
const input={title:"Teste Runner",headers:["Campo","Valor"],rows:[["Status",true],["Itens",2]]};
test("disabled by default even when public SDK method exists",async()=>{
 let calls=0;
 const a=createGitplogTableAdapter({sendRichAIResponse:async()=>{calls++;}});
 assert.equal(a.capabilities.available,false);
 await assert.rejects(a.sendTable("123@s.whatsapp.net",input),{code:"GITPLOG_TRANSPORT_UNAVAILABLE"});
 assert.equal(calls,0);
});
test("uses exact destination, public method and compact original-package attribution",async()=>{
 const calls=[];
 const socket={async sendRichAIResponse(...args){assert.equal(this,socket);calls.push(args);}};
 const a=createGitplogTableAdapter(socket,{enabled:true});
 const result=await a.sendTable("123-456@g.us",input);
 assert.deepEqual(result,{status:"submitted_unverified",provider:"gitplog"});
 assert.deepEqual(calls,[["123-456@g.us",{table:{title:"Teste Runner",headers:["Campo","Valor"],rows:[["Status","Ativado"],["Itens","2"]],footer:"gitplog"}}]]);
 assert.equal(input.rows[0][1],true);
 assert.equal(calls[0][1].table.footer,"gitplog");
 assert.equal(credit,"Based on @gitplog/GO by Gitplog");
 assert.equal(a.capabilities.rendering,"unverified");
});
test("ordinary table helpers and missing SDK methods cannot substitute",async()=>{
 let calls=0;
 const a=createGitplogTableAdapter({sendMessage:async()=>{calls++;},sendInteractiveTable:async()=>{calls++;}},{enabled:true});
 await assert.rejects(a.sendTable("123@lid",input),{code:"GITPLOG_TRANSPORT_UNAVAILABLE"});
 assert.equal(calls,0);
});
test("rejects invalid input, destination and metadata",async()=>{
 let calls=0;
 const a=createGitplogTableAdapter({sendRichAIResponse:async()=>{calls++;}},{enabled:true});
 for(const data of [{...input,rows:[["short"]]},{...input,contextInfo:{}},{...input,footer:"overwrite"}]){
  await assert.rejects(a.sendTable("123@s.whatsapp.net",data));
 }
 await assert.rejects(a.sendTable("123@newsletter",input),{code:"INVALID_CHAT"});
 assert.equal(calls,0);
});
test("uncertain result is never retried or routed through ordinary send",async()=>{
 let calls=0;
 const a=createGitplogTableAdapter({sendRichAIResponse:async()=>{calls++;throw Error("uncertain");},sendMessage:async()=>{throw Error("unexpected");}},{enabled:true});
 await assert.rejects(a.sendTable("123@s.whatsapp.net",input),/uncertain/);
 assert.equal(calls,1);
});
test("does not use a replacement method after initialization",async()=>{
 const socket={sendRichAIResponse:async()=>{}};
 const a=createGitplogTableAdapter(socket,{enabled:true});
 socket.sendRichAIResponse=async()=>{throw Error("unexpected");};
 await assert.rejects(a.sendTable("123@s.whatsapp.net",input),{code:"GITPLOG_TRANSPORT_UNAVAILABLE"});
});
