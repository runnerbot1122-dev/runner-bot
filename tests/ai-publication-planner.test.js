"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createBaseLookup,createPublicationPlanner}=require("../src/utils/aiPublicationPlanner");
const {createFileManager}=require("../src/utils/aiFileManager");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const repo="runnerbot1122-dev/runner-bot",base="feat/ai-terminal-v2",sha="a".repeat(40),name="src/commands/member/publishfixture.js",sender="12345678901@s.whatsapp.net";
const source='module.exports={name:"publishfixture",execute:async ctx=>{await ctx.reply("ok");}};';
let seq=0;
const ctx=(text="",changes={})=>({chat:sender,sender,isOwner:true,isGroup:false,sessionId:"publication-test",prefix:"7",message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...changes});
const lookup=async(c,path)=>({repository:repo,base,baseSha:sha,path,absent:true});
function fixture(entries,requests){
    return createBaseLookup({token:()=>"fixture",request:async(url,opts)=>{
        requests.push(url);
        assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");
        assert.equal(new URL(url).hostname,"api.github.com");
        return new Response(JSON.stringify(url.includes("/git/ref/")?{ref:"refs/heads/"+base,object:{sha,type:"commit"}}:entries));
    }});
}
test("base lookup reads only fixed development ref and directory pinned to its SHA",async()=>{
    const requests=[];
    const read=fixture([{name:"ping.js",path:"src/commands/member/ping.js"}],requests);
    assert.deepEqual(await read(ctx(),name),await lookup(ctx(),name));
    assert.deepEqual(requests,["https://api.github.com/repos/"+repo+"/git/ref/heads/"+base,"https://api.github.com/repos/"+repo+"/contents/src/commands/member?ref="+sha]);
    await assert.rejects(read(ctx({},{isOwner:false}),name),/forbidden/);
    await assert.rejects(read(ctx(),"package.json"),/invalid_path/);
});
test("remote path collision or incomplete directory cannot become a plan",async()=>{
    await assert.rejects(fixture([{name:"PUBLISHFIXTURE.js",path:"src/commands/member/PUBLISHFIXTURE.js"}],[])(ctx(),name),/remote_path_exists/);
    await assert.rejects(fixture(Array.from({length:1000},(_,i)=>({name:i+".js",path:"src/commands/member/"+i+".js"})),[])(ctx(),name),/directory_unconfirmed/);
    await assert.rejects(fixture({message:"not found"},[])(ctx(),name),/directory_unconfirmed/);
});
test("private publication plan binds exact source, proposed branch, session and expiry",async()=>{
    let now=0;
    const c=ctx(),manager=await createFileManager(c);
    try{
        await manager.create(name,source);
        const p=createPublicationPlanner(c,{manager,lookup,now:()=>now});
        const plan=await p.prepare(ctx(),name);
        assert.equal(plan.baseSha,sha);
        assert.equal(plan.sourceHash,(await manager.read(name)).currentHash);
        assert.equal(plan.branch,"ai-draft/"+plan.id);
        assert.equal(plan.publication,"not_started");
        await assert.rejects(p.review(ctx("",{sessionId:"other"}),plan.id),/forbidden/);
        assert.deepEqual(await p.review(ctx(),plan.id),plan);
        await manager.edit(name,plan.sourceHash,source+"\n");
        await assert.rejects(p.review(ctx(),plan.id),/draft_conflict/);
        const next=await p.prepare(ctx(),name);
        now=120000;
        await assert.rejects(p.review(ctx(),next.id),/unknown_plan/);
        assert.equal((await manager.read(name)).source,source+"\n");
    }finally{await manager.close();}
});
test("console prepares and cancels plans privately without model or write access",async()=>{
    const r=createConsoleRouter({enabled:true,lookupPublicationBase:lookup});
    const group="123456-123456@g.us";
    const g=text=>ctx(text,{chat:group,isGroup:true,message:{key:{id:String(++seq),remoteJid:group,participant:sender,fromMe:false}}});
    try{
        await r.handle(ctx("7console shell on"));
        await r.handle(ctx("\\ new "+name+"\n"+source));
        const p=await r.handle(ctx("\\ git plan "+name));
        assert.match(p.text,/Nenhuma branch, commit ou PR criado/);
        const id=/ID: ([a-f0-9]{32})/.exec(p.text)[1];
        assert.match((await r.handle(ctx("\\ git plan-review "+id))).text,/Commit base:/);
        assert.match((await r.handle(ctx("\\ git plan-cancel "+id))).text,/Plano cancelado/);
        await r.handle(g("7console shell on"));
        assert.match((await r.handle(g("\\ git plan "+name))).text,/no privado/);
    }finally{await r.handle(ctx("7console close"));await r.handle(g("7console close"));}
});

test("branch confirmation is one-use and verifies draft and remote base again",async()=>{
    const baseCtx=ctx(),manager=await createFileManager(baseCtx);
    let calls=0,remote=sha;
    try{
        await manager.create(name,source);
        const p=createPublicationPlanner(baseCtx,{manager,lookup:async(c,path)=>({...await lookup(c,path),baseSha:remote}),createBranch:async(c,plan)=>{calls++;return {status:"created",branch:plan.branch,baseSha:plan.baseSha};}});
        let plan=await p.prepare(ctx(),name);
        await assert.rejects(p.confirmBranch(ctx("confirmar branch "+plan.id,{sessionId:"other"}),plan.id),/forbidden/);
        remote="b".repeat(40);
        await assert.rejects(p.confirmBranch(ctx("confirmar branch "+plan.id),plan.id),/base_conflict/);
        assert.equal(calls,0);
        plan=await p.prepare(ctx(),name);
        await manager.edit(name,plan.sourceHash,source+"\n");
        await assert.rejects(p.confirmBranch(ctx("confirmar branch "+plan.id),plan.id),/draft_conflict/);
        assert.equal(calls,0);
        plan=await p.prepare(ctx(),name);
        const result=await p.confirmBranch(ctx("confirmar branch "+plan.id),plan.id);
        assert.equal(result.publication,"branch_created");
        assert.equal(result.branch,plan.branch);
        assert.deepEqual(p.branchStatus(ctx()),result);
        await assert.rejects(p.confirmBranch(ctx("confirmar branch "+plan.id),plan.id),/invalid_confirmation/);
        assert.equal(calls,1);
    }finally{await manager.close();}
});
test("uncertain branch submission is recorded without automatic retry",async()=>{
    const baseCtx=ctx(),manager=await createFileManager(baseCtx);let calls=0;
    try{
        await manager.create(name,source);
        const p=createPublicationPlanner(baseCtx,{manager,lookup,createBranch:async()=>{calls++;throw Error("network");}});
        const plan=await p.prepare(ctx(),name);
        const result=await p.confirmBranch(ctx("confirmar branch "+plan.id),plan.id);
        assert.equal(result.publication,"branch_unconfirmed");
        assert.equal(p.branchStatus(ctx()).branch,plan.branch);
        await assert.rejects(p.confirmBranch(ctx("confirmar branch "+plan.id),plan.id),/invalid_confirmation/);
        assert.equal(calls,1);
    }finally{await manager.close();}
});
test("console branch creation requires explicit confirmation and a configured writer",async()=>{
    let calls=0;
    const r=createConsoleRouter({enabled:true,lookupPublicationBase:lookup,writePublicationBranch:async(c,p)=>{calls++;return {status:"created",branch:p.branch,baseSha:p.baseSha};}});
    try{
        await r.handle(ctx("7console shell on"));
        await r.handle(ctx("\\ new "+name+"\n"+source));
        const p=await r.handle(ctx("\\ git plan "+name));
        const id=/confirmar branch ([a-f0-9]{32})/.exec(p.text)[1];
        assert.equal(calls,0);
        assert.match((await r.handle(ctx("confirmar branch "+id))).text,/Branch criada/);
        assert.match((await r.handle(ctx("\\ git branch-status"))).text,/branch_created/);
        assert.match((await r.handle(ctx("confirmar branch "+id))).text,/confirmação inválida/);
        assert.equal(calls,1);
    }finally{await r.handle(ctx("7console close"));}
});
