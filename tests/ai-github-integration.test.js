"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createClient,formatReport}=require("../src/utils/aiGitHubClient");
const {createRegistry,getRegistry}=require("../src/utils/aiCommandRegistry");
const {directCall,createAgent}=require("../src/utils/aiFunctionCalling");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",sock:{},message:{key:{id:"1",remoteJid:chat,fromMe:false}}};
test("fixed read-only GitHub endpoints and minimal output",async()=>{
    const seen=[];
    const query=createClient({token:()=>"fixture-token",request:async(url,options)=>{
        seen.push(url);assert.equal(options.method,"GET");assert.equal(options.redirect,"error");assert.equal(options.headers.Authorization,"Bearer fixture-token");
        const data=url.includes("/actions/")?{workflow_runs:[{id:123,name:"CI",head_branch:"dev",status:"completed",conclusion:"success"}]}:url.includes("/branches?")?[{name:"dev",commit:{sha:"123456789012345"}}]:url.includes("/commits?")?[{sha:"123456789012345",commit:{message:"untrusted text",committer:{date:"2026-12-06"}}}]:{default_branch:"main",private:true,updated_at:"2026-12-06"};
        return new Response(JSON.stringify(data));
    }});
    for(const view of ["repo","branches","commits","ci"]){
        const report=formatReport(await query(ctx,view));
        assert.doesNotMatch(report,/fixture-token|untrusted text/);
    }
    assert.deepEqual(seen,["https://api.github.com/repos/runnerbot1122-dev/runner-bot","https://api.github.com/repos/runnerbot1122-dev/runner-bot/branches?per_page=5","https://api.github.com/repos/runnerbot1122-dev/runner-bot/commits?per_page=5","https://api.github.com/repos/runnerbot1122-dev/runner-bot/actions/runs?per_page=5"]);
});
test("unauthorized, arbitrary endpoints and missing token fail before network",async()=>{
    const query=createClient({token:()=>"",request:async()=>{throw Error("network forbidden");}});
    await assert.rejects(query({...ctx,isOwner:false},"repo"),{code:"forbidden"});
    await assert.rejects(query({...ctx,isGroup:true},"repo"),{code:"forbidden"});
    for(const view of ["../../user","https://example.invalid","__proto__"])await assert.rejects(query(ctx,view),{code:"unknown_view"});
    await assert.rejects(query(ctx,"repo"),{code:"not_configured"});
});
test("HTTP errors and oversized responses are bounded",async()=>{
    const query=createClient({token:()=>"fixture",request:async()=>new Response("",{status:403})});
    await assert.rejects(query(ctx,"ci"),{code:"access_or_limit"});
    const big=createClient({token:()=>"fixture",request:async()=>new Response("x".repeat(513*1024))});
    await assert.rejects(big(ctx,"repo"),{code:"response_too_large"});
});
test("direct and model tool routing accepts only fixed query views",async()=>{
    const calls=[];
    const registry=createRegistry({loader:new Map([["devgithub",{category:"owner",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
    const text="Bot Alpha, mostra os commits do github";
    assert.deepEqual(directCall(text,"Bot Alpha"),{name:"query_github",arguments:{view:"commits"}});
    assert.deepEqual(directCall("mostra o github actions","Bot Alpha"),{name:"query_github",arguments:{view:"ci"}});
    assert.equal(directCall("mostra os commits; ls","Bot Alpha"),null);
    await assert.rejects(registry.execute(ctx,{name:"query_github",arguments:{view:"repo",url:"https://example.invalid"}}),{code:"invalid_arguments"});
    const agent=createAgent({registry,botName:()=>"Bot Alpha",plan:async()=>{throw Error("unexpected planner");}});
    assert.equal((await agent({ctx:{...ctx,text},messages:[],provider:"gemini",fallback:async()=>{throw Error("unexpected fallback");}})).toolDelivered,true);
    assert.equal(calls[0].command,"devgithub");assert.deepEqual(calls[0].args,["commits"]);
    assert.ok(getRegistry().list(ctx).some(t=>t.name==="query_github"));
});
