"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createSandboxWorker}=require("../src/utils/aiSandboxWorker");
const source='console.log("hello")';
const draft={language:"javascript",source,hash:crypto.createHash("sha256").update(source).digest("hex")};
function fixture({badHash=false,badNetwork=false,failDestroy=false,failExec=false}={}){
    const calls=[],writes=[];
    const box={networkIsolation:badNetwork?"PRIVATE":"ISOLATED",files:{async write(p,s,o){writes.push({p,s,o});}},async exec(command,options){calls.push({command,options});if(failExec)throw Error("transport");return {exitCode:0,stdout:JSON.stringify({hash:badHash?"wrong":draft.hash,result:{status:"passed",exitCode:0,output:"hello"}})};},async destroy(){calls.push("destroy");if(failDestroy)throw Error("cleanup");}};
    const worker=createSandboxWorker({createSandbox:async o=>{calls.push(o);return box;}});
    return {worker,calls,writes};
}
test("fixed sandbox command, allowlisted sources, scoped result and destruction",async()=>{
    const {worker,calls,writes}=fixture();
    const r=await worker({...draft,credential:"must-not-transfer"});
    assert.equal(r.hash,draft.hash);
    assert.equal(r.status,"passed");
    assert.equal(r.output,"hello");
    assert.deepEqual(calls[0],{networkIsolation:"ISOLATED",idleTimeoutMinutes:5,resources:{cpu:2,memoryGB:1}});
    assert.equal(writes.length,6);
    assert.deepEqual(JSON.parse(writes.at(-1).s),draft);
    assert.ok(writes.every(w=>w.o.mode===0o600));
    assert.ok(!calls[1].command.includes(source));
    assert.equal(calls[1].options.ephemeral,true);
    assert.equal(calls.at(-1),"destroy");
});
test("invalid draft never provisions sandbox",async()=>{const {worker,calls}=fixture();await assert.rejects(worker({...draft,hash:"invalid"}),/invalid_draft/);assert.equal(calls.length,0);});
test("private networking rejected and sandbox destroyed",async()=>{const {worker,calls,writes}=fixture({badNetwork:true});await assert.rejects(worker(draft),/runner_unavailable/);assert.equal(writes.length,0);assert.equal(calls.at(-1),"destroy");});
test("hash mismatch is rejected and sandbox destroyed",async()=>{const {worker,calls}=fixture({badHash:true});await assert.rejects(worker(draft),/unconfirmed_result/);assert.equal(calls.at(-1),"destroy");});
test("failed execution still destroys sandbox",async()=>{const {worker,calls}=fixture({failExec:true});await assert.rejects(worker(draft),/transport/);assert.equal(calls.at(-1),"destroy");});
test("unconfirmed destruction blocks later executions",async()=>{const {worker,calls}=fixture({failDestroy:true});await assert.rejects(worker(draft),/cleanup_unconfirmed/);const n=calls.length;await assert.rejects(worker(draft),/cleanup_unconfirmed/);assert.equal(calls.length,n);});
test("only one active execution",async()=>{const {worker}=fixture();const first=worker(draft);await assert.rejects(worker(draft),/busy/);await first;});
