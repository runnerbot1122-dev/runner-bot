"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createProtocol}=require("../src/utils/aiWorkerProtocol");
const source="console.log(5);",draft={language:"javascript",source,hash:crypto.createHash("sha256").update(source).digest("hex")};
function pair(now=()=>1000){const key=crypto.randomBytes(32);return [createProtocol({key,now}),createProtocol({key,now})];}
test("authenticated request and result roundtrip without executing source",()=>{
    const [client,worker]=pair(),req=client.request(draft),accepted=worker.accept(req.wire);
    assert.equal(accepted.source,source);assert.equal(accepted.hash,draft.hash);
    const res=worker.respond(req.id,{status:"passed",exitCode:0,output:"5"});
    const got=client.receive(res);assert.equal(got.output,"5");assert.equal(got.outputTrusted,false);assert.equal(got.id,req.id);
    assert.throws(()=>client.receive(res),/unknown_result/);
    assert.throws(()=>worker.respond(req.id,{status:"passed",exitCode:0,output:"5"}),/unknown_request/);
});
test("rejects tampering, wrong keys and request/result substitution",()=>{
    const [client,worker]=pair(),req=client.request(draft);
    assert.throws(()=>worker.accept({...req.wire,payload:req.wire.payload.replace("console.log(5)","console.log(6)")}),/invalid_signature/);
    assert.throws(()=>createProtocol({key:crypto.randomBytes(32)}).accept(req.wire),/invalid_signature/);
    assert.throws(()=>client.receive(req.wire),/invalid_signature/);
    worker.accept(req.wire);
    assert.throws(()=>worker.accept(req.wire),/replay/);
});
test("rejects expired requests and results",()=>{
    let time=1000;const [client,worker]=pair(()=>time);
    const expired=client.request(draft);time+=60000;assert.throws(()=>worker.accept(expired.wire),/invalid_request/);
    const req=client.request(draft);worker.accept(req.wire);
    const res=worker.respond(req.id,{status:"passed",exitCode:0,output:"5"});time+=60000;
    assert.throws(()=>client.receive(res),/unknown_result/);
});
test("validates draft hash and preserves output truncation",()=>{
    const [client,worker]=pair();
    assert.throws(()=>client.request({...draft,hash:"0".repeat(64)}),/invalid_draft/);
    assert.throws(()=>client.request({...draft,language:"shell"}),/invalid_draft/);
    const req=client.request(draft);worker.accept(req.wire);
    const res=worker.respond(req.id,{status:"passed",exitCode:0,output:"x".repeat(4000)});
    const got=client.receive(res);assert.equal(got.output.length,3000);assert.equal(got.truncated,true);
});
test("bounds pending requests and rejects malformed key and wire",()=>{
    assert.throws(()=>createProtocol({key:Buffer.alloc(8)}),/invalid_key/);
    const [client,worker]=pair();
    assert.throws(()=>worker.accept({payload:"x".repeat(131073),mac:"a".repeat(64)}),/invalid_message/);
    for(let i=0;i<64;i++)client.request(draft);
    assert.throws(()=>client.request(draft),/busy/);
});
