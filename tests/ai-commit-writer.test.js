"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createCommitWriter}=require("../src/utils/aiCommitWriter");
const {createBranchManager}=require("../src/utils/aiBranchManager");
const {createBaseLookup}=require("../src/utils/aiPublicationPlanner");
const {createPullRequestWriter}=require("../src/utils/aiPullRequestWriter");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const repo="runnerbot1122-dev/runner-bot",base="feat/ai-terminal-v2",sha="a".repeat(40),oid="b".repeat(40),id="1".repeat(32),sender="12345678901@s.whatsapp.net",name="src/commands/member/commitfixture.js";
const source='module.exports={name:"commitfixture",execute:async ctx=>{await ctx.reply("ok");}};';
const hash=crypto.createHash("sha256").update(source).digest("hex");
const plan={id,repository:repo,base,baseSha:sha,branch:"ai-draft/"+id,path:name,sourceHash:hash,publication:"branch_created",commitMessage:"feat: add commitfixture command"};
let seq=0;
const ctx=(text="",changes={})=>({chat:sender,sender,isOwner:true,isGroup:false,sessionId:"commit-test",prefix:"7",message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...changes});
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
function success(input){return {data:{createCommitOnBranch:{clientMutationId:input.clientMutationId,commit:{oid,parents:{nodes:[{oid:sha}]}}}}};}
test("commit writer uses atomic expected head, exact reviewed UTF-8 source, and a single file",async()=>{
    let calls=0;
    const write=createCommitWriter({token:()=>"fixture",request:async(url,opts)=>{
        calls++;
        assert.equal(url,"https://api.github.com/graphql");assert.equal(opts.method,"POST");assert.equal(opts.redirect,"error");
        const {query,variables:{input}}=JSON.parse(opts.body);
        assert.match(query,/createCommitOnBranch/);
        assert.deepEqual(input,{branch:{repositoryNameWithOwner:repo,branchName:plan.branch},expectedHeadOid:sha,clientMutationId:id,message:{headline:plan.commitMessage},fileChanges:{additions:[{path:name,contents:Buffer.from(source).toString("base64")}]}});
        return response(success(input));
    }});
    assert.deepEqual(await write(ctx(),plan,source),{status:"committed",branch:plan.branch,commitSha:oid,baseSha:sha,sourceHash:hash});
    assert.equal(calls,1);
    for(const p of [{...plan,branch:"main"},{...plan,path:"package.json"},{...plan,publication:"branch_unconfirmed"},{...plan,repository:"other/repo"}])await assert.rejects(write(ctx(),p,source),/invalid_plan/);
    await assert.rejects(write(ctx(),plan,source+"\n"),/draft_conflict/);
    await assert.rejects(write(ctx("",{isOwner:false}),plan,source),/forbidden/);
    assert.equal(calls,1);
});
test("conflict or uncertain GraphQL response is not treated as a successful commit",async()=>{
    for(const request of [async()=>response({errors:[{message:"Head changed"}]}),async()=>response({data:{createCommitOnBranch:{clientMutationId:id,commit:{oid,parents:{nodes:[{oid:"c".repeat(40)}]}}}}}),async()=>{throw Error("network");}]){
        let calls=0;
        const write=createCommitWriter({token:()=>"fixture",request:async(...args)=>{calls++;return request(...args);}});
        assert.deepEqual(await write(ctx(),plan,source),{status:"unconfirmed"});
        assert.equal(calls,1);
    }
});
function simulatedGitHub(){
    const branches=new Map([[base,sha]]),files=new Map(),writes=[];
    const request=async(url,opts)=>{
        if(opts.method==="GET"){
            if(url.includes("/git/ref/heads/")){
                const ref=url.split("/git/ref/heads/")[1];
                return response({ref:"refs/heads/"+ref,object:{type:"commit",sha:branches.get(ref)}});
            }
            if(url.includes("/contents/")){
                if(url.endsWith("?ref="+oid))return response({type:"file",path:name,encoding:"base64",content:Buffer.from(source).toString("base64"),size:Buffer.byteLength(source)});
                return response([]);
            }
        }
        if(url.endsWith("/git/refs")){
            const body=JSON.parse(opts.body),branch=body.ref.slice("refs/heads/".length);
            assert.match(branch,/^ai-draft\/[a-f0-9]{32}$/);assert.equal(body.sha,sha);assert.equal(branches.has(branch),false);
            branches.set(branch,sha);writes.push("branch");
            return response({ref:body.ref,object:{type:"commit",sha}},201);
        }
        if(url==="https://api.github.com/graphql"){
            const input=JSON.parse(opts.body).variables.input;
            const branch=input.branch.branchName;
            writes.push("commit");
            if(branches.get(branch)!==input.expectedHeadOid)return response({errors:[{message:"Head changed"}]});
            const file=input.fileChanges.additions[0];
            assert.equal(file.path,name);assert.equal(input.fileChanges.additions.length,1);
            files.set(branch,Buffer.from(file.contents,"base64").toString("utf8"));branches.set(branch,oid);
            return response(success(input));
        }
        if(url.endsWith("/pulls")){
            const input=JSON.parse(opts.body);
            assert.equal(input.base,base);assert.equal(input.draft,true);
            assert.equal(branches.get(input.head),oid);
            writes.push("pr");
            return response({number:42,state:"open",draft:true,head:{ref:input.head,sha:oid,repo:{full_name:repo}},base:{ref:base,sha,repo:{full_name:repo}},html_url:"https://github.com/"+repo+"/pull/42"},201);
        }
        throw Error("unexpected route");
    };
    return {branches,files,writes,lookup:createBaseLookup({request,token:()=>"read-fixture"}),create:createBranchManager({request,token:()=>"write-fixture"}),commit:createCommitWriter({request,token:()=>"write-fixture"}),pr:createPullRequestWriter({request,token:()=>"write-fixture"})};
}
async function setup(g){
    const router=createConsoleRouter({enabled:true,lookupPublicationBase:g.lookup,writePublicationBranch:g.create,writePublicationCommit:g.commit,writePublicationPR:g.pr});
    await router.handle(ctx("7console shell on"));
    await router.handle(ctx("\\ new "+name+"\n"+source));
    const p=await router.handle(ctx("\\ git plan "+name));
    const planId=/confirmar branch ([a-f0-9]{32})/.exec(p.text)[1];
    return {router,planId};
}
test("console to real clients to stateful GitHub fixture: plan, branch, commit and status",async()=>{
    const g=simulatedGitHub(),{router,planId}=await setup(g);
    try{
        assert.deepEqual(g.writes,[]);
        const b=await router.handle(ctx("confirmar branch "+planId));
        assert.match(b.text,/Branch criada/);
        assert.match(b.text,/confirmar commit/);
        assert.deepEqual(g.writes,["branch"]);
        const c=await router.handle(ctx("confirmar commit "+planId));
        assert.match(c.text,/Commit publicado:/);
        assert.equal(g.files.get("ai-draft/"+planId),source);
        assert.equal(g.branches.get(base),sha);
        assert.equal(g.branches.get("ai-draft/"+planId),oid);
        assert.match((await router.handle(ctx("\\ git branch-status"))).text,/committed/);
        assert.match((await router.handle(ctx("confirmar commit "+planId))).text,/inválida/);
        assert.deepEqual(g.writes,["branch","commit"]);
    }finally{await router.handle(ctx("7console close"));}
});
test("concurrent branch head change cannot overwrite the remote branch",async()=>{
    const g=simulatedGitHub(),{router,planId}=await setup(g);
    try{
        await router.handle(ctx("confirmar branch "+planId));
        const branch="ai-draft/"+planId;
        g.branches.set(branch,"c".repeat(40));
        const r=await router.handle(ctx("confirmar commit "+planId));
        assert.match(r.text,/Commit não confirmado/);
        assert.equal(g.branches.get(branch),"c".repeat(40));
        assert.equal(g.files.size,0);
        assert.match((await router.handle(ctx("confirmar commit "+planId))).text,/inválida/);
        assert.deepEqual(g.writes,["branch","commit"]);
    }finally{await router.handle(ctx("7console close"));}
});

test("complete console publication reaches a reviewed draft PR and preserves the development base",async()=>{
    const g=simulatedGitHub(),{router,planId}=await setup(g);
    try{
        await router.handle(ctx("confirmar branch "+planId));
        const c=await router.handle(ctx("confirmar commit "+planId));
        assert.match(c.text,/confirmar pr/);
        assert.deepEqual(g.writes,["branch","commit"]);
        const p=await router.handle(ctx("confirmar pr "+planId));
        assert.match(p.text,/PR rascunho aberto:/);
        assert.match(p.text,/pull\/42/);
        assert.equal(g.branches.get(base),sha);
        assert.deepEqual(g.writes,["branch","commit","pr"]);
        assert.match((await router.handle(ctx("\\ git branch-status"))).text,/pr_opened/);
        assert.match((await router.handle(ctx("confirmar pr "+planId))).text,/inválida/);
        assert.deepEqual(g.writes,["branch","commit","pr"]);
    }finally{await router.handle(ctx("7console close"));}
});
test("changed head prevents PR submission",async()=>{
    const g=simulatedGitHub(),{router,planId}=await setup(g);
    try{
        await router.handle(ctx("confirmar branch "+planId));
        await router.handle(ctx("confirmar commit "+planId));
        g.branches.set("ai-draft/"+planId,"c".repeat(40));
        assert.match((await router.handle(ctx("confirmar pr "+planId))).text,/verificação prévia falhou/);
        assert.deepEqual(g.writes,["branch","commit"]);
    }finally{await router.handle(ctx("7console close"));}
});

test("tested publication gates every remote write on exact source and functional result",async()=>{
    const g=simulatedGitHub();
    let pass=false,tests=0;
    const runDraft=async d=>{tests++;const decoded=require("../src/utils/aiCommandTest").decodeTest(d.source);assert.equal(decoded.source,source);assert.deepEqual(decoded.cases,[{args:[],expected:"ok"}]);return {hash:d.hash,status:pass?"passed":"failed",exitCode:pass?0:1,output:"fixture"};};
    const router=createConsoleRouter({enabled:true,lookupPublicationBase:g.lookup,writePublicationBranch:g.create,writePublicationCommit:g.commit,writePublicationPR:g.pr,runDraft});
    try{
        await router.handle(ctx("7console shell on"));
        await router.handle(ctx("\\ new "+name+"\n"+source));
        const command="\\ git publish "+name+'\n[{"args":[],"expected":"ok"}]';
        assert.match((await router.handle(ctx(command))).text,/Nenhum plano de publicação criado/);
        assert.deepEqual(g.writes,[]);
        pass=true;
        const p=await router.handle(ctx(command));
        assert.match(p.text,/Testes funcionais: 1 caso/);
        const planId=/confirmar branch ([a-f0-9]{32})/.exec(p.text)[1];
        assert.deepEqual(g.writes,[]);
        await router.handle(ctx("confirmar branch "+planId));
        await router.handle(ctx("confirmar commit "+planId));
        assert.match((await router.handle(ctx("confirmar pr "+planId))).text,/PR rascunho aberto/);
        assert.deepEqual(g.writes,["branch","commit","pr"]);
        assert.equal(tests,2);
        assert.equal(g.files.get("ai-draft/"+planId),source);
    }finally{await router.handle(ctx("7console close"));}
});
