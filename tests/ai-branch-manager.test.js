"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createBranchManager}=require("../src/utils/aiBranchManager");
const id="1".repeat(32),sha="a".repeat(40),repo="runnerbot1122-dev/runner-bot",base="feat/ai-terminal-v2",sender="12345678901@s.whatsapp.net";
const plan={id,repository:repo,base,baseSha:sha,branch:"ai-draft/"+id};
const ctx={isOwner:true,isGroup:false,sessionId:"test",chat:sender,sender,message:{key:{id:"1",remoteJid:sender,fromMe:false}}};
const result={ref:"refs/heads/"+plan.branch,object:{type:"commit",sha}};
function response(body,status=201){return new Response(JSON.stringify(body),{status});}
test("creates only the exact planned reference with a separate write credential",async()=>{
    let calls=0;
    const create=createBranchManager({token:()=>"fixture-write",request:async(url,opts)=>{
        calls++;
        assert.equal(url,"https://api.github.com/repos/"+repo+"/git/refs");
        assert.equal(opts.method,"POST");assert.equal(opts.redirect,"error");
        assert.equal(opts.headers.Authorization,"Bearer fixture-write");
        assert.deepEqual(JSON.parse(opts.body),{ref:result.ref,sha});
        return response(result);
    }});
    assert.deepEqual(await create(ctx,plan),{status:"created",branch:plan.branch,baseSha:sha});
    assert.equal(calls,1);
});
test("rejects other repos, branches, invalid base and unauthorized callers before HTTP",async()=>{
    const create=createBranchManager({token:()=>"fixture",request:async()=>{throw Error("must_not_request");}});
    for(const p of [{...plan,repository:"other/repo"},{...plan,branch:"main"},{...plan,branch:base},{...plan,base:"main"},{...plan,baseSha:"invalid"}])await assert.rejects(create(ctx,p),/invalid_plan/);
    await assert.rejects(create({...ctx,isOwner:false},plan),/forbidden/);
    await assert.rejects(create({...ctx,isGroup:true},plan),/forbidden/);
    await assert.rejects(createBranchManager({token:()=>""})(ctx,plan),/github_write_not_configured/);
});
test("conflicts, invalid responses and transport failures never assert creation or retry",async()=>{
    for(const request of [async()=>response({},422),async()=>response({...result,object:{type:"commit",sha:"b".repeat(40)}}),async()=>{throw Error("network");}]){
        let calls=0;
        const create=createBranchManager({token:()=>"fixture",request:async(...args)=>{calls++;return request(...args);}});
        assert.deepEqual(await create(ctx,plan),{status:"unconfirmed"});
        assert.equal(calls,1);
    }
});
