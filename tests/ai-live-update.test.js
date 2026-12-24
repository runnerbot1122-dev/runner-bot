"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createChecker,formatReport}=require("../src/utils/aiLiveUpdate");
const {createRegistry,getRegistry}=require("../src/utils/aiCommandRegistry");
const {directCall}=require("../src/utils/aiFunctionCalling");
const chat="123@s.whatsapp.net",installed="a".repeat(40),candidate="b".repeat(40);
const ctx={chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",sock:{},message:{key:{id:"1",remoteJid:chat,fromMe:false}}};
const run={id:1,workflow_id:1,run_attempt:1,head_sha:candidate,head_branch:"main",event:"push",status:"completed",conclusion:"success"};
function fixture({head=candidate,comparison={status:"ahead",merge_base_commit:{sha:installed}},runs=[run],count=runs.length}={}){
    const calls=[];
    const check=createChecker({token:()=>"fixture",current:()=>installed,request:async(url,options)=>{
        calls.push(url);assert.equal(options.method,"GET");assert.equal(options.redirect,"error");
        const data=url.endsWith("/commits/main")?{sha:head}:url.includes("/compare/")?comparison:{workflow_runs:runs,total_count:count};
        return new Response(JSON.stringify(data));
    }});
    return {check,calls};
}
test("same version and divergence do not claim available update",async()=>{
    const same=fixture({head:installed});assert.equal((await same.check(ctx)).status,"current");assert.equal(same.calls.length,1);
    const diverged=fixture({comparison:{status:"diverged",merge_base_commit:{sha:"c".repeat(40)}}});
    assert.equal((await diverged.check(ctx)).status,"diverged");assert.equal(diverged.calls.length,2);
});
test("exact candidate successful push CI is observational only",async()=>{
    const {check,calls}=fixture();
    const result=await check(ctx);
    assert.equal(result.status,"review_required");assert.equal(result.ci,"observed_success");
    assert.match(calls[2],new RegExp("head_sha="+candidate));
    assert.match(formatReport(result),/não comprova todos os checks obrigatórios/);
    assert.match(formatReport(result),/Nenhuma atualização/);
});
test("newer failures, unrelated runs and incomplete results never pass",async()=>{
    for(const runs of [[run,{...run,id:2,conclusion:"failure"}],[{...run,head_sha:installed}],[{...run,event:"pull_request"}],[{...run,status:"in_progress",conclusion:null}],[]]){
        assert.equal((await fixture({runs}).check(ctx)).ci,"not_approved");
    }
    assert.equal((await fixture({count:2}).check(ctx)).ci,"incomplete");
});
test("missing credentials, unknown version and unauthorized requests fail closed",async()=>{
    const request=async()=>{throw Error("network forbidden");};
    const check=createChecker({request,token:()=>"",current:()=>installed});
    await assert.rejects(check({...ctx,isOwner:false}),{code:"forbidden"});
    await assert.rejects(check({...ctx,isGroup:true}),{code:"forbidden"});
    await assert.rejects(check(ctx),{code:"not_configured"});
    await assert.rejects(createChecker({request,token:()=>"fixture",current:()=>"unknown"})(ctx),{code:"unknown_installed_version"});
    await assert.rejects(fixture({head:"../../user"}).check(ctx),{code:"invalid_response"});
});
test("natural update check routes only to read-only command",async()=>{
    const calls=[];
    const registry=createRegistry({loader:new Map([["devupdate",{category:"owner",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
    const req=directCall("Bot Alpha, verifica as atualizações do bot","Bot Alpha");
    assert.deepEqual(req,{name:"check_update",arguments:{}});
    assert.equal(directCall("atualiza o bot","Bot Alpha"),null);
    await registry.execute(ctx,req);
    assert.equal(calls[0].command,"devupdate");assert.deepEqual(calls[0].args,[]);
    await assert.rejects(registry.execute(ctx,{name:"check_update",arguments:{deploy:true}}),{code:"invalid_arguments"});
    assert.ok(getRegistry().list(ctx).some(t=>t.name==="check_update"));
});
