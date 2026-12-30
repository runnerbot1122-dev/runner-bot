"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createSupervisorRuntime}=require("../scripts/altare-supervisor-runtime.cjs");
const {createJournal}=require("../src/utils/altareSupervisorProtocol");
const a="a".repeat(40),b="b".repeat(40),c="c".repeat(40),receipt={id:"fixture"};
function fixture({failReady=false,failApply=false,failStop=false,failRestore=false,wrongRevision=false,failPublish=false}={}){
 let current=a,previous=null,running=null;const calls=[],notifications=[],journal=createJournal();
 const plan={schema:1,revision:b,from:{[a]:["src/utils/example.js"]}};
 const runtime=createSupervisorRuntime({
  readPlan:async()=>plan,readRevision:async()=>current,
  apply:async p=>{assert.equal(running,null);calls.push("apply");current=p.revision;if(failApply)throw Error("fixture");},
  restore:async(target,from)=>{assert.equal(running,null);assert.equal(current,from);calls.push("restore:"+target);if(failRestore)throw Error("fixture");current=target;},
  launch:async rev=>{assert.equal(running,null);assert.equal(current,rev);calls.push("launch:"+rev);running={rev};return running;},
  stop:async child=>{assert.equal(child,running);calls.push("stop:"+child.rev);if(failStop)throw Error("fixture");running=null;},
  waitReady:async(child,rev)=>{assert.equal(child,running);calls.push("ready:"+rev);if(failReady&&rev===b)throw Error("fixture");return {ready:true,revision:wrongRevision&&rev===b?c:rev};},
  publish:async(child,r,result)=>{assert.equal(child,running);assert.equal(r,receipt);calls.push("notify");notifications.push(result);if(failPublish)throw Error("fixture");},
  readSubject:async()=>"Correção do menu",
  readPrevious:async()=>previous,writePrevious:async v=>{previous=v;calls.push("persist");},journal
 });
 return {runtime,calls,notifications,journal,get previous(){return previous;},get current(){return current;},get running(){return running;}};
}
test("full update stops old process, validates readiness, then persists and notifies",async()=>{
 const f=fixture();await f.runtime.start();const job=await f.runtime.prepare("update");
 assert.deepEqual(await f.runtime.execute("update",job,receipt),{status:"applied",revision:b});
 assert.deepEqual(f.calls,["launch:"+a,"ready:"+a,"stop:"+a,"apply","launch:"+b,"ready:"+b,"persist","notify"]);
 assert.deepEqual(f.previous,{current:b,previous:a});
 assert.deepEqual(f.notifications,[{ready:true,applied:true,revision:b,subject:"Correção do menu"}]);
 await assert.rejects(f.runtime.execute("update",job,receipt),{code:"SUPERVISOR_JOB_INVALID"});
 assert.equal(f.runtime.status().ready,true);
});
test("candidate boot failure or mismatched readiness restores and starts old code before notification",async()=>{
 for(const options of [{failReady:true},{wrongRevision:true},{failApply:true}]){
  const f=fixture(options);await f.runtime.start();const job=await f.runtime.prepare("update");
  assert.deepEqual(await f.runtime.execute("update",job,receipt),{status:"recovered",revision:a});
  assert.equal(f.current,a);assert.equal(f.running.rev,a);assert.equal(f.previous,null);
  assert.deepEqual(f.notifications,[{ready:true,applied:false,revision:a}]);
  assert.ok(f.calls.indexOf("restore:"+a)<f.calls.lastIndexOf("ready:"+a));
 }
});
test("failed shutdown never checks out or launches a second process",async()=>{
 const f=fixture({failStop:true});await f.runtime.start();const job=await f.runtime.prepare("update");
 await assert.rejects(f.runtime.execute("update",job,receipt));
 assert.equal(f.current,a);assert.ok(!f.calls.includes("apply"));assert.equal(f.running.rev,a);
 assert.equal(f.notifications.length,0);assert.equal(f.runtime.status().ready,false);
});
test("failed rollback fails closed; no successful progress is emitted",async()=>{
 const f=fixture({failReady:true,failRestore:true});await f.runtime.start();const job=await f.runtime.prepare("update");
 await assert.rejects(f.runtime.execute("update",job,receipt));
 assert.equal(f.running,null);assert.equal(f.runtime.status().ready,false);assert.equal(f.notifications.length,0);
});
test("manual rollback and restart share one supervised process",async()=>{
 const f=fixture();await f.runtime.start();await assert.rejects(f.runtime.prepare("rollback"),{code:"NO_PREVIOUS_RELEASE"});
 const job=await f.runtime.prepare("update");await f.runtime.execute("update",job,receipt);
 const rollback=await f.runtime.prepare("rollback");assert.deepEqual(await f.runtime.execute("rollback",rollback),{status:"applied",revision:a});
 const restart=await f.runtime.prepare("restart");assert.deepEqual(await f.runtime.execute("restart",restart),{status:"restarted",revision:a});
 assert.equal(f.running.rev,a);await f.runtime.close();assert.equal(f.running,null);
});
test("notification outage does not roll back healthy revision and forged jobs are rejected",async()=>{
 const f=fixture({failPublish:true});await f.runtime.start();
 await assert.rejects(f.runtime.execute("update",{action:"update",before:a,target:b,plan:{}}),{code:"SUPERVISOR_JOB_INVALID"});
 const job=await f.runtime.prepare("update");assert.equal((await f.runtime.execute("update",job,receipt)).status,"applied");
 assert.equal(f.running.rev,b);
});
