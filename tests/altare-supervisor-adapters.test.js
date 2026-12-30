"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {EventEmitter}=require("node:events"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createProcessAdapter,createRevisionStore}=require("../scripts/altare-supervisor-adapters.cjs");
const {createDelivery}=require("../src/utils/altareSupervisorDelivery");
const {VERSION}=require("../src/utils/altareSupervisorProtocol");
const sha="a".repeat(40),other="b".repeat(40),jid="123@s.whatsapp.net",receipt={remoteJid:jid,id:"MSG123",fromMe:true};
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(){
 let time=0,child,checks=0;
 const adapter=createProcessAdapter({root:"/fixture",env:{PATH:"/usr/bin"},attach:()=>({close(){}}),ensureStopped:()=>{checks++;},spawnChild:(bin,args,opts)=>{
  assert.equal(bin,process.execPath);assert.deepEqual(args,["index.js"]);assert.equal(opts.cwd,"/fixture");assert.equal(opts.env.BOT_BUILD_COMMIT,sha);assert.equal(opts.stdio[3],"ipc");
  child=new EventEmitter();child.connected=true;child.kill=signal=>{assert.equal(signal,"SIGTERM");child.emit("exit",0);};return child;
 },clock:()=>time,wait:async ms=>{time+=ms;},readyTimeout:2000,request:async(url,opts)=>{assert.equal(url,"http://127.0.0.1:27906/api/ready");assert.equal(opts.redirect,"error");return new Response('{"status":"ok","mode":"live"}');}});
 return {adapter,get child(){return child;},get checks(){return checks;}};
}
test("requires exact child readiness and local health and prevents overlapping processes",async()=>{
 const f=fixture(),child=f.adapter.launch(sha);
 assert.throws(()=>f.adapter.launch(sha),/SUPERVISOR_LAUNCH_REFUSED/);
 child.emit("message",{protocol:VERSION,kind:"ready",revision:other});
 await assert.rejects(f.adapter.waitReady(child,sha),/SUPERVISOR_READY_TIMEOUT/);
 await f.adapter.stop(child);assert.ok(f.checks>=2);
 const next=f.adapter.launch(sha);next.emit("message",{protocol:VERSION,kind:"ready",revision:sha});
 // new fixture clock starts at prior timeout, readiness works for new deadline
 assert.deepEqual(await f.adapter.waitReady(next,sha),{ready:true,revision:sha});
 await f.adapter.stop(next);
});
test("persistent revision record is private and refuses invalid revisions or symbolic links",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-manager-test-"));
 try{
  const store=createRevisionStore(root);
  assert.equal(await store.readPrevious(),null);
  await store.writePrevious({current:sha,previous:other});
  assert.deepEqual(await store.readPrevious(),{current:sha,previous:other});
  const file=path.join(root,".altare-manager-previous.json");
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  await assert.rejects(store.writePrevious({current:sha,previous:sha}),/REVISION_STORE_INVALID/);
  fs.unlinkSync(file);fs.symlinkSync("/dev/null",file);await assert.rejects(store.readPrevious(),/REVISION_STORE_INVALID/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("reconnected child edits original outgoing owner message only for verified revision",async()=>{
 const channel=new EventEmitter(),sent=[],frames=[];
 channel.connected=true;channel.send=m=>sent.push(m);
 const d=createDelivery({channel,enabled:()=>true,revision:()=>sha,isOwner:j=>j===jid,getName:()=>"Nome"});
 const sock={sendMessage:async(j,p)=>frames.push([j,p])};
 d.open(sock);assert.deepEqual(sent[0],{kind:"ready",revision:sha,protocol:VERSION});
 const m={protocol:VERSION,kind:"delivery",id:"a".repeat(36),receipt,outcome:{ready:true,applied:true,revision:sha,subject:"Menu"}};
 channel.emit("message",{...m,outcome:{...m.outcome,revision:other}});await tick();assert.equal(frames.length,0);
 channel.emit("message",m);await tick();assert.equal(frames.length,1);assert.deepEqual(frames[0][1].edit,receipt);
 assert.match(frames[0][1].text,/100%/);assert.equal(sent.at(-1).ok,true);
 channel.emit("message",m);await tick();assert.equal(frames.length,1);
 d.close(sock);channel.emit("message",{...m,id:"b".repeat(36)});await tick();assert.equal(frames.length,1);
});
test("restored revision does not claim 100 percent or applied update",async()=>{
 const channel=new EventEmitter(),frames=[];channel.connected=true;channel.send=()=>{};
 const d=createDelivery({channel,enabled:()=>true,revision:()=>sha,isOwner:j=>j===jid,getName:()=>"Nome"});
 d.open({sendMessage:async(j,p)=>frames.push(p)});
 channel.emit("message",{protocol:VERSION,kind:"delivery",id:"a".repeat(36),receipt,outcome:{ready:true,applied:false,revision:sha}});await tick();
 assert.match(frames[0].text,/restaurada/);assert.doesNotMatch(frames[0].text,/100%|Atualização aplicada/);
});
