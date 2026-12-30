"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createCheck}=require("../src/commands/owner/aicheck");
test("live diagnostic reports actual synthetic requests without secrets, chat content or duplicate sends",async()=>{
 const calls=[],sent=[];
 const c=createCheck({allowed:()=>true,env:{GEMINI_API_KEY:"private-test-key",NVIDIA_API_KEY:"other-test-key"},now:()=>1000,generate:async(p,m,o)=>{calls.push([p,m,o]);if(p==="nvidia")throw Object.assign(Error("private upstream message"),{code:"timeout"});return {text:"OK"};},send:async(ctx,table)=>sent.push(table)});
 const ctx={text:"private chat fixture",reply:async()=>assert.fail("unexpected"),args:[]};
 assert.deepEqual(await c.execute(ctx),{ok:true});
 assert.equal(calls.length,2);assert.equal(sent.length,1);
 assert.deepEqual(calls.map(x=>x[0]),["gemini","nvidia"]);
 assert.ok(calls.every(x=>x[1][0].content==="Responda apenas OK."&&x[2].timeoutMs===12000));
 assert.deepEqual(sent[0].rows[0],["gemini","Respondeu","0 ms"]);
 assert.deepEqual(sent[0].rows[2],["nvidia","Timeout","0 ms"]);
 assert.doesNotMatch(JSON.stringify(sent),/private|other-test-key/);
});
test("checks refuse internal callers, arbitrary arguments and repeated probes",async()=>{
 let calls=0;const c=createCheck({allowed:ctx=>ctx.isOwner===true,env:{GEMINI_API_KEY:"fixture"},now:()=>1000,generate:async()=>{calls++;return {text:"OK"};},send:async()=>{}});
 const ctx={isOwner:true,args:[],reply:async()=>{},prefix:"7"};
 for(const invalid of [{isOwner:false},{isInternal:true},{aiToolCall:true},{args:["secret"]}])assert.equal((await c.execute({...ctx,...invalid})).ok,false);
 assert.equal(calls,0);assert.equal((await c.execute(ctx)).ok,true);
 assert.equal((await c.execute(ctx)).ok,false);assert.equal(calls,1);
});
