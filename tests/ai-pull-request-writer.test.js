"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createPullRequestWriter}=require("../src/utils/aiPullRequestWriter");
const repository="runnerbot1122-dev/runner-bot",base="feat/ai-terminal-v2",id="1".repeat(32),baseSha="a".repeat(40),commitSha="b".repeat(40),sender="12345678901@s.whatsapp.net";
const source='module.exports={name:"example",execute:async ctx=>ctx.reply("ok")};';
const plan={repository,base,id,branch:"ai-draft/"+id,baseSha,commitSha,path:"src/commands/member/example.js",sourceHash:crypto.createHash("sha256").update(source).digest("hex"),publication:"committed"};
const ctx={chat:sender,sender,isOwner:true,isGroup:false,sessionId:"test",message:{key:{id:"1",remoteJid:sender,fromMe:false}}};
const url="https://github.com/"+repository+"/pull/7";
const result={number:7,state:"open",draft:true,head:{ref:plan.branch,sha:commitSha,repo:{full_name:repository}},base:{ref:base,sha:baseSha,repo:{full_name:repository}},html_url:url};
function fixture({file=source,head=commitSha,pr=result,failPost=false}={}){
    const calls=[];
    const open=createPullRequestWriter({token:()=>"fixture",request:async(address,opts)=>{
        calls.push({address,method:opts.method,body:opts.body});
        assert.equal(opts.redirect,"error");
        const suffix=address.split("/repos/"+repository)[1];
        if(suffix==="/git/ref/heads/"+base)return new Response(JSON.stringify({ref:"refs/heads/"+base,object:{type:"commit",sha:baseSha}}));
        if(suffix==="/git/ref/heads/"+plan.branch)return new Response(JSON.stringify({ref:"refs/heads/"+plan.branch,object:{type:"commit",sha:head}}));
        if(suffix==="/contents/"+plan.path+"?ref="+commitSha)return new Response(JSON.stringify({type:"file",path:plan.path,size:Buffer.byteLength(file),encoding:"base64",content:Buffer.from(file).toString("base64")}));
        if(suffix==="/pulls"&&opts.method==="POST"){
            if(failPost)throw Error("network");
            return new Response(JSON.stringify(pr),{status:201});
        }
        throw Error("unexpected route");
    }});
    return {open,calls};
}
test("opens only a draft PR with verified exact source and development base",async()=>{
    const {open,calls}=fixture();
    assert.deepEqual(await open(ctx,plan),{status:"opened",number:7,url,commitSha,branch:plan.branch});
    assert.deepEqual(calls.map(c=>c.method),["GET","GET","GET","POST"]);
    const body=JSON.parse(calls[3].body);
    assert.equal(body.base,base);assert.equal(body.head,plan.branch);assert.equal(body.draft,true);
    assert.match(body.body,/Functional tests are not attested/);
});
test("head or content mismatch aborts before any mutation",async()=>{
    for(const opts of [{file:source+"\n"},{head:"c".repeat(40)}]){
        const {open,calls}=fixture(opts);
        assert.equal((await open(ctx,plan)).status,"conflict");
        assert.ok(calls.every(c=>c.method==="GET"));
    }
});
test("malformed plans and nonowners are rejected before API requests",async()=>{
    const {open,calls}=fixture();
    for(const p of [{...plan,base:"main"},{...plan,branch:"main"},{...plan,publication:"branch_created"},{...plan,path:"package.json"}])await assert.rejects(open(ctx,p),/invalid_plan/);
    await assert.rejects(open({...ctx,isOwner:false},plan),/forbidden/);
    assert.equal(calls.length,0);
});
test("uncertain or mismatched creation response is not retried or called successful",async()=>{
    for(const opts of [{failPost:true},{pr:{...result,draft:false}},{pr:{...result,head:{...result.head,sha:"c".repeat(40)}}}]){
        const {open,calls}=fixture(opts);
        assert.deepEqual(await open(ctx,plan),{status:"unconfirmed"});
        assert.equal(calls.filter(c=>c.method==="POST").length,1);
    }
});
