"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{EventEmitter}=require("node:events");
const {createUpdateCommand}=require("../src/utils/altareUpdateProgress");
const {createPreviewCommand}=require("../src/utils/altareReleasePreview");
const {createCommand}=require("../src/utils/altareSupervisorCommands");
const {createReportCommand}=require("../src/utils/altareReportTable");
const {createClient,attachSupervisor,VERSION}=require("../src/utils/altareSupervisorProtocol");
const {createDelivery}=require("../src/utils/altareSupervisorDelivery");
const {createAdmin}=require("../src/utils/altareAdmin");
const chat="123-456@g.us",actor="5511999999999@s.whatsapp.net",key={remoteJid:chat,id:"MSG1",fromMe:true},sha="a".repeat(40),other="b".repeat(40);
const ctx={chat,sender:actor,isGroup:true,isOwner:true,args:[],prefix:"7",message:{key:{remoteJid:chat,id:"REQ1",participant:actor,fromMe:false}},reply:async()=>{}};
const tick=()=>new Promise(r=>setImmediate(r));
test("verified group owner submits update and carries a scoped group receipt",async()=>{
 const frames=[],calls=[];
 const command=createUpdateCommand({isAltare:()=>true,getName:()=>"Bot",isOwnerIdentity:j=>j===actor,client:{prepare:async a=>{calls.push(a);return {ticket:"fixture"};},commit:async(t,r)=>calls.push(r)}});
 const c={...ctx,sock:{sendMessage:async(j,p)=>{assert.equal(j,chat);frames.push(p);return {key};}}};
 assert.deepEqual(await command.execute(c),{ok:true,accepted:true});
 assert.deepEqual(calls,["update",{...key,actor}]);
 assert.deepEqual(frames.slice(1).map(x=>x.edit),[key,key]);
 for(const invalid of [{...c,isOwner:false},{...c,sender:"999@lid"},{...c,aiToolCall:true}])assert.equal((await command.execute(invalid)).ok,false);
 assert.equal(calls.length,2);
});
test("group receipt accepted over IPC only with actor and valid group destination",async()=>{
 const parent=new EventEmitter(),child=new EventEmitter(),receipts=[];
 parent.connected=child.connected=true;
 parent.send=(m,cb)=>{queueMicrotask(()=>child.emit("message",m));cb?.();};
 child.send=(m,cb)=>{queueMicrotask(()=>parent.emit("message",m));cb?.();};
 const mgr=attachSupervisor({child:parent,prepare:async()=>({}),execute:async(a,d,r)=>receipts.push(r)});
 const client=createClient({channel:child}),p=await client.prepare("update");
 await assert.rejects(client.commit(p.ticket,key),{code:"INVALID_RECEIPT"});
 await assert.rejects(client.commit(p.ticket,{...key,actor:"not-jid"}),{code:"INVALID_RECEIPT"});
 await client.commit(p.ticket,{...key,actor});assert.deepEqual(receipts,[{...key,actor}]);mgr.close();
});
test("reconnected child edits same group only if actor remains owner and member",async()=>{
 const channel=new EventEmitter(),sent=[],frames=[];channel.connected=true;channel.send=m=>sent.push(m);
 const d=createDelivery({channel,enabled:()=>true,revision:()=>sha,isOwner:j=>j===actor,getName:()=>"Bot"});
 let members=[];
 d.open({groupMetadata:async()=>({participants:members}),sendMessage:async(j,p)=>frames.push([j,p])});
 const m={protocol:VERSION,kind:"delivery",id:"a".repeat(36),receipt:{...key,actor},outcome:{ready:true,applied:true,revision:sha}};
 channel.emit("message",m);await tick();assert.equal(frames.length,0);
 members=[{id:actor}];channel.emit("message",{...m,id:"b".repeat(36)});await tick();
 assert.equal(frames.length,1);assert.equal(frames[0][0],chat);assert.deepEqual(frames[0][1].edit,key);assert.match(frames[0][1].text,/100%/);
});
test("group owner can preview and request rollback, restart or logs",async()=>{
 const frames=[],calls=[],client={prepare:async a=>{calls.push(a);return {ticket:"fixture",events:[]};},commit:async()=>{}};
 for(const action of ["rollback","restart","logs"])assert.equal((await createCommand(action,action,{client,isAltare:()=>true}).execute(ctx)).ok,true);
 const command=createPreviewCommand({revision:async()=>sha,readPlan:async()=>({revision:other,from:{[sha]:["src/utils/example.js"]}}),getName:()=>"Bot"});
 assert.equal((await command.execute({...ctx,sock:{sendMessage:async(j,p)=>{frames.push(p);return {key};}}})).ok,true);
 assert.equal(frames.at(-1).edit.remoteJid,chat);assert.deepEqual(calls,["rollback","restart","logs"]);
});
test("version and diagnostics render CODY-style native table data for authorized owner in group",async()=>{
 const tables=[],read=createAdmin({revision:async()=>sha,runtime:()=>({node:"24.24.0",platform:"linux",arch:"x64",host:"altare"}),stats:async()=>({bavail:20,bsize:1048576}),memory:()=>({rss:2*1048576}),uptime:()=>61});
 for(const kind of ["version","diagnostics"]){
  const command=createReportCommand(kind,{read,send:async(c,t)=>{assert.equal(c.chat,chat);tables.push(t);}});
  assert.equal((await command.execute(ctx)).ok,true);
  assert.equal((await command.execute({...ctx,isOwner:false})).ok,false);
 }
 assert.deepEqual(tables[0].headers,["Property","Value"]);assert.ok(tables[0].rows.some(r=>r[0]==="Commit"&&r[1]===sha));
 assert.ok(tables[1].rows.some(r=>r[0]==="Free disk"&&r[1]==="20 MiB"));assert.equal(tables.length,2);
});
