"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createDraftAgent}=require("../src/utils/aiDraftAgent");
const {createFileManager}=require("../src/utils/aiFileManager");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const {decodeTest}=require("../src/utils/aiCommandTest");
const name="src/commands/member/buildfixture.js",chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";
const good='module.exports={name:"buildfixture",description:"Echo",execute:async ctx=>{await ctx.reply(ctx.args[0]);}};';
const bad='module.exports={name:"buildfixture",description:"Echo",execute:async ctx=>{await ctx.reply("wrong");}};';
const cases=[{args:["hello"],expected:"hello"}];
let seq=0;
const ctx=(text="",changes={})=>({chat,sender,sessionId:"build-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text,...changes});
const run=async d=>{const passed=decodeTest(d.source).source===good;return {hash:d.hash,status:passed?"passed":"failed",exitCode:passed?0:1,output:"fixture"};};
test("build repairs a failed initial candidate, retains cases, and waits for approval",async()=>{
    const base=ctx(),manager=await createFileManager(base),requests=[];
    try{
        const agent=createDraftAgent(base,{manager,runDraft:async d=>{requests.push(decodeTest(d.source));return run(d);},generate:async input=>{
            assert.deepEqual(input.functional.cases,cases);
            if(input.source){assert.equal(input.functional.feedback,"reply_cases_failed");return {source:good,summary:"Corrected"};}
            return {source:bad,summary:"Initial"};
        }});
        const p=await agent.propose(ctx(),{mode:"build",name,task:"Echo",cases});
        assert.equal(p.functional.attempts,2);
        assert.equal(p.functional.sourceHash,p.hash);
        assert.deepEqual(requests,[{source:bad,cases},{source:good,cases}]);
        assert.deepEqual(await manager.list(),[]);
        await assert.rejects(agent.confirm(ctx("confirmar alteracao "+p.id,{sessionId:"other"}),p.id),/forbidden/);
        await agent.confirm(ctx("confirmar alteracao "+p.id),p.id);
        assert.equal((await manager.read(name)).source,good);
    }finally{await manager.close();}
});
test("failed builds are bounded and cannot create files; existing paths are rejected",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    let attempts=0;
    try{
        const agent=createDraftAgent(base,{manager,runDraft:run,generate:async()=>{attempts++;return {source:bad,summary:"Fixture"};}});
        await assert.rejects(agent.propose(ctx(),{mode:"build",name:"src/commands/member/ping.js",task:"Echo",cases}),/command_path_exists/);
        assert.equal(attempts,0);
        await assert.rejects(agent.propose(ctx(),{mode:"build",name,task:"Echo",cases}),/build_(?:cases|contract|review|syntax)_failed/);
        assert.equal(attempts,2);
        assert.deepEqual(await manager.list(),[]);
    }finally{await manager.close();}
});
test("name mismatch and unreviewed structure cannot reach the worker",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        for(const source of [good.replace('name:"buildfixture"','name:"other"'),good.replace("await ctx.reply","await ctx.unknown")]){
            const agent=createDraftAgent(base,{manager,runDraft:async()=>{throw Error("must_not_run");},generate:async()=>({source,summary:"Fixture"})});
            await assert.rejects(agent.propose(ctx(),{mode:"build",name,task:"Echo",cases}),/build_(?:cases|contract|review|syntax)_failed/);
        }
        assert.deepEqual(await manager.list(),[]);
    }finally{await manager.close();}
});
test("group console supports one-request build and separate review",async()=>{
    const router=createConsoleRouter({enabled:true,generateCode:async()=>({source:good,summary:"Fixture"}),runDraft:run});
    try{
        await router.handle(ctx("7console shell on"));
        const p=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Echo",cases})));
        assert.match(p.text,/Teste funcional: passed/);
        const id=/confirmar alteracao ([a-f0-9]{32})/.exec(p.text)[1];
        assert.match((await router.handle(ctx("confirmar alteracao "+id))).text,/Rascunho atualizado/);
        assert.match((await router.handle(ctx("\\ cat "+name))).text,/ctx.args/);
    }finally{await router.handle(ctx("7console close"));}
});
