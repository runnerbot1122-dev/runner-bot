"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {encodeTest,decodeTest,validateCases,testCommand}=require("../src/utils/aiCommandTest");
const {createDraftAgent}=require("../src/utils/aiDraftAgent");
const {createFileManager}=require("../src/utils/aiFileManager");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const {runConsoleDraft}=require("../scripts/ai-console-runner");
const name="src/commands/member/functionalfixture.js",chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";
const before='module.exports={name:"functionalfixture",execute:async ctx=>{await ctx.reply("wrong");}};';
const after='module.exports={name:"functionalfixture",execute:async ctx=>{await ctx.reply(ctx.args[0]);}};';
const cases=[{args:["hello"],expected:"hello"},{args:["world"],expected:"world"}];
let seq=0;
const ctx=(text="",changes={})=>({chat,sender,sessionId:"functional-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text,...changes});
const fixture=async d=>({hash:d.hash,status:decodeTest(d.source).source===after?"passed":"failed",exitCode:decodeTest(d.source).source===after?0:1,output:"fixture"});
test("test cases are bounded data, bound to the exact source and authenticated request hash",async()=>{
    const d=encodeTest(before,cases);
    assert.deepEqual(decodeTest(d.source),{source:before,cases});
    assert.notEqual(d.hash,encodeTest(after,cases).hash);
    assert.notEqual(d.hash,encodeTest(before,[{args:[],expected:"other"}]).hash);
    for(const value of [[],[{args:[],expected:"x",script:"x"}],[{args:[1],expected:"x"}],[{args:[],expected:""}]])assert.throws(()=>validateCases(value));
    await assert.rejects(testCommand(before,cases,async d=>({...await fixture(d),hash:"0".repeat(64)})),/unconfirmed_result/);
    assert.equal((await testCommand(before,cases,fixture)).status,"failed");
});
test("test-driven correction preserves owner cases and requires separate approval",async()=>{
    const base=ctx(),manager=await createFileManager(base),observed=[];
    try{
        await manager.create(name,before);
        const agent=createDraftAgent(base,{manager,runDraft:async d=>{observed.push(decodeTest(d.source));return fixture(d);},generate:async input=>{
            assert.deepEqual(input.functional.cases,cases);
            assert.equal(input.functional.status,"failed");
            return {source:after,summary:"Usa argumento."};
        }});
        const p=await agent.propose(ctx(),{mode:"fix-test",name,task:"Corrija a resposta.",cases});
        assert.equal(p.functional.beforeStatus,"failed");assert.equal(p.functional.afterStatus,"passed");
        assert.equal(p.functional.sourceHash,p.hash);
        assert.deepEqual(observed,[{source:before,cases},{source:after,cases}]);
        assert.equal((await manager.read(name)).source,before);
        await agent.confirm(ctx("confirmar alteracao "+p.id),p.id);
        assert.equal((await manager.read(name)).source,after);
    }finally{await manager.close();}
});
test("failed retest and infrastructure errors never produce an approved repair",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        await manager.create(name,before);
        const agent=createDraftAgent(base,{manager,runDraft:async d=>({hash:d.hash,status:"failed",exitCode:1,output:"fixture"}),generate:async()=>({source:after,summary:"Fixture"})});
        await assert.rejects(agent.propose(ctx(),{mode:"fix-test",name,task:"Corrija.",cases}),/functional_still_failed/);
        assert.equal((await manager.read(name)).source,before);
        const unavailable=createDraftAgent(base,{manager,runDraft:async d=>({hash:d.hash,status:"timeout",exitCode:null,output:""}),generate:async()=>{throw Error("must_not_generate");}});
        await assert.rejects(unavailable.propose(ctx(),{mode:"fix-test",name,task:"Corrija.",cases}),/functional_unconfirmed/);
    }finally{await manager.close();}
});
test("group console runs owner tests and creates a separate reviewable repair",async()=>{
    const router=createConsoleRouter({enabled:true,runDraft:fixture,generateCode:async()=>({source:after,summary:"Usa argumento."})});
    try{
        await router.handle(ctx("7console shell on"));
        await router.handle(ctx("\\ new "+name+"\n"+before));
        const t=await router.handle(ctx("\\ ai test "+name+"\n"+JSON.stringify(cases)));
        assert.match(t.text,/Erro na execução/);
        const p=await router.handle(ctx("\\ ai fix-test "+name+"\n"+JSON.stringify(cases)));
        assert.match(p.text,/Teste da proposta: passed/);
        const id=/confirmar alteracao ([a-f0-9]{32})/.exec(p.text)[1];
        assert.match((await router.handle(ctx("confirmar alteracao "+id))).text,/Rascunho atualizado/);
        assert.match((await router.handle(ctx("\\ ai test "+name+"\n"+JSON.stringify(cases)))).text,/Execução concluída/);
    }finally{await router.handle(ctx("7console close"));}
});
test("actual Docker worker distinguishes incorrect and correct command replies",{skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1",timeout:80000},async()=>{
    const failed=await runConsoleDraft(encodeTest(before,cases));
    assert.equal(failed.status,"failed",failed.output);
    const passed=await runConsoleDraft(encodeTest(after,cases));
    assert.equal(passed.status,"passed",passed.output);
});


test("multi-message cases validate bounded ordered replies and preserve the contract in the worker",async()=>{
    const {generateCases}=require("../src/utils/aiDraftAgent");
    const media={kind:"document",fileName:"resultado.txt",text:"Resultado: 42"};
    const expectedReplies=[{type:"text",text:"Resultado pronto."},{type:"media",media},{type:"text",text:"Concluído."}];
    const plan=[{args:[],expectedReplies}];
    const result=await generateCases({task:"Envie três mensagens separadas: texto, documento e confirmação",name},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
        assert.ok(JSON.parse(opts.body).generationConfig.responseSchema.properties.cases.items.properties.expectedReplies);
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({supported:true,cases:plan})}]}}]}));
    }});
    assert.deepEqual(result,plan);
    assert.deepEqual(decodeTest(encodeTest(after,plan).source).cases,plan);
    for(const invalid of [
        [expectedReplies[0]],
        [expectedReplies[1],expectedReplies[1]],
        [expectedReplies[0],{type:"media",media:{...media,fileName:"../private.txt"}}],
        Array(5).fill(expectedReplies[0]),
        [expectedReplies[0],{type:"text",text:"x",unexpected:true}]
    ])assert.throws(()=>validateCases([{args:[],expectedReplies:invalid}]),/invalid_test_cases/);
});
test("actual isolated worker distinguishes a correct mixed sequence from reordered responses",{skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1",timeout:80000},async()=>{
    const media={kind:"document",fileName:"resultado.txt",text:"42"};
    const plan=[{args:[],expectedReplies:[{type:"text",text:"Pronto"},{type:"media",media}]}];
    const correct='module.exports={name:"functionalfixture",execute:async ctx=>{await ctx.reply("Pronto");await ctx.replyMedia('+JSON.stringify(media)+');}};';
    const incorrect='module.exports={name:"functionalfixture",execute:async ctx=>{await ctx.replyMedia('+JSON.stringify(media)+');await ctx.reply("Pronto");}};';
    const success=await runConsoleDraft(encodeTest(correct,plan));
    assert.equal(success.status,"passed",success.output);
    const failure=await runConsoleDraft(encodeTest(incorrect,plan));
    assert.equal(failure.status,"failed",failure.output);
});
