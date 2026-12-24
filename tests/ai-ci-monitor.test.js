"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const {createCIMonitor}=require("../src/utils/aiCIMonitor");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const repo="runnerbot1122-dev/runner-bot",base="feat/ai-terminal-v2",branch="ai-draft/"+"1".repeat(32),sha="a".repeat(40),baseSha="b".repeat(40),sender="12345678901@s.whatsapp.net";
let seq=0;
const ctx=(text="",changes={})=>({chat:sender,sender,isOwner:true,isGroup:false,sessionId:"ci-test",prefix:"7",message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...changes});
const target={number:7,commitSha:sha,baseSha};
const pr={number:7,state:"open",draft:true,head:{sha,ref:branch,repo:{full_name:repo}},base:{sha:baseSha,ref:base,repo:{full_name:repo}}};
const run={id:42,run_attempt:1,head_sha:sha,head_branch:branch,event:"push",status:"completed",conclusion:"success"};
function fixture({pull=pr,fresh=pull,runs=[run],total=runs.length,jobs={total_count:1,jobs:[{name:"syntax-only",conclusion:"failure"}]}}={}){
    const calls=[];let reads=0;
    const query=createCIMonitor({token:()=>"fixture",request:async(url,opts)=>{
        calls.push(url);assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");
        let data;
        if(url.endsWith("/pulls/7"))data=reads++?fresh:pull;
        else if(url.includes("/actions/workflows/ai-draft-validation.yml/runs?")){assert.match(url,new RegExp("head_sha="+sha));data={total_count:total,workflow_runs:runs};}
        else if(url.includes("/actions/runs/42/attempts/1/jobs"))data=jobs;
        else throw Error("unexpected route");
        return new Response(JSON.stringify(data));
    }});
    return {query,calls};
}
test("exact head monitoring separates success, failure, pending and no run",async()=>{
    for(const [runs,status] of [[[run],"passed"],[[{...run,conclusion:"failure"}],"failed"],[[{...run,status:"in_progress",conclusion:null}],"pending"],[[],"not_found"],[[{...run,head_sha:"c".repeat(40)}],"not_found"],[[{...run,conclusion:"cancelled"}],"inconclusive"]]){
        const r=await fixture({runs}).query(ctx(),target);
        assert.equal(r.status,status);assert.equal(r.releaseApproved,false);assert.equal(r.coverage,"syntax_only");
        if(status==="failed")assert.deepEqual(r.failedJobs,["syntax-only"]);
    }
});
test("newer run takes precedence and stale or incomplete evidence cannot approve",async()=>{
    const r=await fixture({runs:[run,{...run,id:43,status:"queued",conclusion:null}]}).query(ctx(),target);
    assert.equal(r.status,"pending");assert.equal(r.runId,43);
    assert.equal((await fixture({pull:{...pr,head:{...pr.head,sha:"c".repeat(40)}}}).query(ctx(),target)).status,"stale");
    assert.equal((await fixture({fresh:{...pr,base:{...pr.base,sha:"c".repeat(40)}}}).query(ctx(),target)).status,"stale");
    await assert.rejects(fixture({total:31}).query(ctx(),target),/ci_incomplete/);
    await assert.rejects(fixture().query(ctx("",{isOwner:false}),target),/forbidden/);
});
test("console can check an explicit PR and SHA after a new session",async()=>{
    const {query}=fixture(),r=createConsoleRouter({enabled:true,queryPublicationCI:query});
    try{
        await r.handle(ctx("7console shell on"));
        assert.match((await r.handle(ctx("\\ git ci"))).text,/Informe o PR/);
        const result=await r.handle(ctx("\\ git ci 7 "+sha));
        assert.match(result.text,/Validação de sintaxe aprovada/);
        assert.match(result.text,/não atesta comportamento funcional/);
    }finally{await r.handle(ctx("7console close"));}
});
test("actual workflow shell checks valid JS without executing it, rejects invalid or extra changes",{skip:process.platform!=="linux"},()=>{
    const yaml=fs.readFileSync(path.join(__dirname,"../.github/workflows/ai-draft-validation.yml"),"utf8");
    const script=yaml.split("        run: |\n")[1].trimEnd().split("\n").map(l=>l.slice(10)).join("\n");
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"draft-ci-"));
    const git=(...args)=>execFileSync("git",args,{cwd:dir,stdio:["ignore","pipe","pipe"],encoding:"utf8"}).trim();
    try{
        git("init","-q");git("config","user.name","CI Fixture");git("config","user.email","fixture@example.invalid");git("commit","--allow-empty","-m","base");
        const parent=git("rev-parse","HEAD");
        fs.mkdirSync(path.join(dir,"src/commands/member"),{recursive:true});
        const file=path.join(dir,"src/commands/member/fixture.js");
        for(const [source,extra,expected] of [["throw new Error('must not execute');",false,0],["module.exports = ;",false,1],["module.exports = {};",true,1]]){
            git("reset","--hard",parent);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,source);
            if(extra)fs.writeFileSync(path.join(dir,"extra.txt"),"extra");
            git("add",".");git("commit","-m","fixture");
            const r=spawnSync("bash",["-c",script],{cwd:dir,env:{...process.env,GITHUB_SHA:git("rev-parse","HEAD")},encoding:"utf8"});
            assert.equal(r.status,expected,r.stderr);
        }
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
