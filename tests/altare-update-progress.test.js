"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {EventEmitter}=require("node:events");
const {progressText,progressKey,createUpdateCommand}=require("../src/utils/altareUpdateProgress");
const {createClient,attachSupervisor}=require("../src/utils/altareSupervisorProtocol");
const chat="123@s.whatsapp.net",key={remoteJid:chat,fromMe:true,id:"MSG123"},sha="a".repeat(40);
const ctx={chat,isOwner:true,isGroup:false,message:{key:{remoteJid:chat,fromMe:false}},prefix:"7",reply:async()=>{}};
test("ten-segment progress and verified final display",()=>{
 const stages=["checking","prepared","starting","installed","validated","ready"];
 const percentages=[0,30,40,70,90,100];
 for(let i=0;i<stages.length;i++){
  const out=progressText("Nome",stages[i],{ready:true,revision:sha,subject:"Correção do menu"});
  assert.match(out,/^\*Nome • LIVE\*/);
  assert.ok(out.includes("["+"▓".repeat(percentages[i]/10)+"░".repeat(10-percentages[i]/10)+"] "+percentages[i]+"%"));
  assert.equal(out.includes("Atualização aplicada"),i===5);
 }
 assert.throws(()=>progressText("Nome","ready",{revision:sha}),/UPDATE_NOT_VERIFIED/);
 assert.throws(()=>progressText("Nome","ready",{ready:true,revision:"main"}),/UPDATE_NOT_VERIFIED/);
 assert.ok(progressText("Nome","ready",{ready:true,revision:sha,subject:"Correção do menu"}).includes("Commit: `aaaaaaaaaaaa`"));
});
test("edits only verified outgoing key, acknowledges before committing and never claims 100 prematurely",async()=>{
 const frames=[],order=[];
 const c=createUpdateCommand({isAltare:()=>true,getName:()=>"Nome",client:{prepare:async()=>{order.push("prepare");return {ticket:"fixture"};},commit:async(t,k)=>{order.push("commit");assert.deepEqual(k,key);}}});
 const result=await c.execute({...ctx,sock:{sendMessage:async(j,p)=>{assert.equal(j,chat);frames.push(p);order.push("send");return {key};}}});
 assert.deepEqual(result,{ok:true,accepted:true});
 assert.deepEqual(order,["send","prepare","send","send","commit"]);
 assert.ok(!frames[0].edit);
 assert.deepEqual(frames.slice(1).map(f=>f.edit),[key,key]);
 assert.deepEqual(frames.map(f=>Number(f.text.match(/\] (\d+)%/)[1])),[0,30,40]);
});
test("unauthorized, internal and mismatched edit key never submit update",async()=>{
 let calls=0;
 const c=createUpdateCommand({isAltare:()=>true,getName:()=>"Nome",client:{prepare:async()=>{calls++;}}});
 for(const cctx of [{...ctx,isOwner:false},{...ctx,isGroup:true},{...ctx,aiToolCall:true},{...ctx,isInternal:true},{...ctx,sock:{sendMessage:async()=>({key:{...key,remoteJid:"456@s.whatsapp.net"}})}}])assert.equal((await c.execute(cctx)).ok,false);
 assert.equal(calls,0);assert.equal(progressKey({...key,fromMe:false},chat),null);
});
test("prepare failure edits the same message without claiming update applied",async()=>{
 const frames=[];
 const c=createUpdateCommand({isAltare:()=>true,getName:()=>"Nome",client:{prepare:async()=>{throw Object.assign(Error(),{code:"RELEASE_PLAN_UNAVAILABLE"});}}});
 await c.execute({...ctx,sock:{sendMessage:async(j,p)=>{frames.push(p);return {key};}}});
 assert.equal(frames.length,2);assert.deepEqual(frames[1].edit,key);assert.match(frames[1].text,/Nenhuma revisão aprovada/);
 assert.doesNotMatch(frames[1].text,/100%|Atualização aplicada/);
});
test("IPC passes only validated update message receipt",async()=>{
 const parent=new EventEmitter(),child=new EventEmitter(),calls=[];
 parent.connected=child.connected=true;
 parent.send=(m,cb)=>{queueMicrotask(()=>child.emit("message",m));cb?.();};
 child.send=(m,cb)=>{queueMicrotask(()=>parent.emit("message",m));cb?.();};
 const manager=attachSupervisor({child:parent,prepare:async()=>({}),execute:async(a,d,r)=>calls.push(r)});
 const client=createClient({channel:child}),p=await client.prepare("update");
 await assert.rejects(client.commit(p.ticket,{...key,remoteJid:"group@g.us"}),{code:"INVALID_RECEIPT"});
 await client.commit(p.ticket,key);assert.deepEqual(calls,[key]);
 const rollback=await client.prepare("rollback");
 await assert.rejects(client.commit(rollback.ticket,key),{code:"INVALID_RECEIPT"});
 manager.close();
});
