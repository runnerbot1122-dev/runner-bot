"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRecovery}=require("../src/utils/aiPublicationRecovery");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const repo="runnerbot1122-dev/runner-bot",base="feat/ai-terminal-v2",id="1".repeat(32),branch="ai-draft/"+id,sha="a".repeat(40),sender="12345678901@s.whatsapp.net";
let seq=0;
const ctx=(text="",changes={})=>({chat:sender,sender,isOwner:true,isGroup:false,sessionId:"recovery-test",prefix:"7",message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...changes});
const pr={number:7,state:"open",draft:true,head:{ref:branch,sha,repo:{full_name:repo}},base:{ref:base,repo:{full_name:repo}},html_url:"https://github.com/"+repo+"/pull/7"};
function fixture({prs=[pr],freshSha=sha}={}){
    const calls=[];let reads=0;
    const recover=createRecovery({token:()=>"fixture",request:async(url,opts)=>{
        calls.push(url);assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");
        const data=url.includes("/git/ref/heads/")?{ref:"refs/heads/"+branch,object:{type:"commit",sha:reads++?freshSha:sha}}:prs;
        return new Response(JSON.stringify(data));
    }});
    return {recover,calls};
}
test("remote recovery is read-only and does not restore review approval or write authority",async()=>{
    const {recover,calls}=fixture();
    const r=await recover(ctx(),id);
    assert.equal(r.headSha,sha);
    assert.equal(r.prs[0].headMatches,true);
    assert.equal(r.reviewAttested,false);assert.equal(r.writeAuthorized,false);
    assert.equal(calls.length,3);
    await assert.rejects(recover(ctx(),"main"),/invalid_publication_id/);
    await assert.rejects(recover(ctx("",{isOwner:false}),id),/forbidden/);
    assert.equal(calls.length,3);
});
test("mismatched or incomplete remote evidence is rejected",async()=>{
    await assert.rejects(fixture({freshSha:"b".repeat(40)}).recover(ctx(),id),/recovery_unconfirmed/);
    await assert.rejects(fixture({prs:[{...pr,base:{...pr.base,ref:"main"}}]}).recover(ctx(),id),/recovery_unconfirmed/);
    await assert.rejects(fixture({prs:Array.from({length:30},()=>pr)}).recover(ctx(),id),/recovery_unconfirmed/);
    assert.deepEqual((await fixture({prs:[]}).recover(ctx(),id)).prs,[]);
});
test("fresh private console can recover branch and PR without a previous local plan",async()=>{
    const r=createConsoleRouter({enabled:true,queryPublicationRecovery:fixture().recover});
    try{
        await r.handle(ctx("7console shell on"));
        const response=await r.handle(ctx("\\ git recover "+id));
        assert.match(response.text,/HEAD correspondente/);
        assert.match(response.text,/não recupera aprovações/);
    }finally{await r.handle(ctx("7console close"));}
});
