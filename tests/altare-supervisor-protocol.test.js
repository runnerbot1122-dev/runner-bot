"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {EventEmitter}=require("node:events");
const {VERSION,createJournal,attachSupervisor,createClient}=require("../src/utils/altareSupervisorProtocol");
const {createCommand}=require("../src/utils/altareSupervisorCommands");
function pair(){
 const parent=new EventEmitter(),child=new EventEmitter();
 parent.connected=child.connected=true;
 parent.send=(m,cb)=>{queueMicrotask(()=>child.emit("message",m));cb?.();};
 child.send=(m,cb)=>{queueMicrotask(()=>parent.emit("message",m));cb?.();};
 return {parent,child};
}
test("two-phase protocol does not execute until ticket is committed and cannot replay",async()=>{
 const {parent,child}=pair(),calls=[];
 const control=attachSupervisor({child:parent,prepare:async action=>({action,revision:"fixture"}),execute:async(a,d)=>calls.push([a,d])});
 const client=createClient({channel:child});
 const p=await client.prepare("update");assert.equal(calls.length,0);
 await assert.rejects(client.prepare("rollback"),{code:"SUPERVISOR_BUSY"});
 await client.commit(p.ticket);assert.deepEqual(calls,[["update",{action:"update",revision:"fixture"}]]);
 await assert.rejects(client.commit(p.ticket),{code:"INVALID_TICKET"});
 assert.equal((await client.prepare("logs")).events[0].event,"update_requested");
 control.close();
});
test("expired tickets and invalid message shapes never execute",async()=>{
 const {parent,child}=pair();let now=0,calls=0;
 const control=attachSupervisor({child:parent,clock:()=>now,ttl:10,prepare:async()=>({}),execute:async()=>{calls++;}});
 const client=createClient({channel:child});const p=await client.prepare("restart");now=11;
 await assert.rejects(client.commit(p.ticket),{code:"INVALID_TICKET"});
 await assert.rejects(client.prepare("shell"),{code:"INVALID_REQUEST"});
 const response=new Promise(resolve=>child.once("message",resolve));
 child.send({protocol:VERSION,id:"a".repeat(36),kind:"prepare",action:"update",ref:"untrusted"});
 assert.equal((await response).code,"INVALID_REQUEST");assert.equal(calls,0);control.close();
});
test("disconnected client and bounded structured journal",async()=>{
 await assert.rejects(createClient({channel:new EventEmitter()}).prepare("update"),{code:"SUPERVISOR_UNAVAILABLE"});
 const journal=createJournal({limit:2,clock:()=>new Date(0).toISOString()});
 journal.add("boot");journal.add("ready");journal.add("update_applied");
 assert.deepEqual(journal.list().map(x=>x.event),["ready","update_applied"]);
 assert.throws(()=>journal.add("arbitrary text"),{code:"INVALID_EVENT"});
});
const chat="123@s.whatsapp.net",ctx={chat,isOwner:true,isGroup:false,prefix:"7",message:{key:{remoteJid:chat,fromMe:false}}};
test("command blocks non-owner, group and args; acknowledges before commit",async()=>{
 const order=[];
 const c=createCommand("atualizar","update",{isAltare:()=>true,client:{prepare:async()=>{order.push("prepare");return {ticket:"fixture"};},commit:async()=>order.push("commit")}});
 const reply=async()=>order.push("reply");
 await c.execute({...ctx,isOwner:false,reply});await c.execute({...ctx,isGroup:true,reply});await c.execute({...ctx,args:["bad"],reply});
 assert.deepEqual(order,["reply","reply","reply"]);order.length=0;
 assert.deepEqual(await c.execute({...ctx,reply}),{ok:true,accepted:true});
 assert.deepEqual(order,["prepare","reply","commit"]);
});
test("no commit when acknowledgement fails",async()=>{
 let committed=false;
 const c=createCommand("rollback","rollback",{isAltare:()=>true,client:{prepare:async()=>({ticket:"fixture"}),commit:async()=>{committed=true;}}});
 await assert.rejects(c.execute({...ctx,reply:async()=>{throw Error("offline");}}),/offline/);
 assert.equal(committed,false);
});
