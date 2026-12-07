"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {astReview,diagnoseDraft,formatDiagnosis}=require("../src/utils/aiBugDetection");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const name="src/commands/member/example.js";
test("AST recognizes command shape and ignores references in comments and strings",()=>{
    const r=astReview('/* ctx.fake() */ module.exports={name:"example",description:"ctx.unknown()",execute:async ctx=>{await ctx.reply("ok");}};');
    assert.equal(r.status,"no_obvious_findings");
    assert.deepEqual(r.findings,[]);
    assert.equal(r.complete,false);
});
test("AST reports duplicate aliases, invalid execute, unawaited replies and context mutations",()=>{
    const r=astReview('module.exports={name:["EXAMPLE","example"],execute:async ctx=>{\nctx.reply("ok");\nctx.isOwner=true;\nctx["unknown"]();\n},category:"member",name:["EXAMPLE","example"]};');
    for(const code of ["duplicate_export_property","duplicate_command_alias","reply_not_awaited","trusted_context_assignment","ctx_call_unreviewed","explicit_category_review"])assert.ok(r.findings.some(f=>f.code===code),code);
    assert.equal(r.findings.find(f=>f.code==="reply_not_awaited").line,2);
    assert.ok(astReview('module.exports={name:"x",execute:42};').findings.some(f=>f.code==="execute_function_unverified"));
});
test("real syntax failure has a confirmed status; advisory findings are not runtime failures",async()=>{
    const r=await diagnoseDraft(name,"module.exports = ;");
    assert.equal(r.status,"syntax_error");
    assert.equal(r.findings[0].severity,"confirmed");
    assert.equal(r.findings[0].line,1);
    assert.equal(r.executed,false);
    const valid=await diagnoseDraft(name,'module.exports={name:"x",execute:async ctx=>ctx.reply("ok")};');
    assert.equal(valid.syntax,"passed");
    assert.equal(valid.status,"no_obvious_findings");
    assert.match(formatDiagnosis(valid),/Código não executado/);
    const timeout=await diagnoseDraft(name,"module.exports={};",{check:async()=>({status:"timeout",exitCode:null,output:""})});
    assert.equal(timeout.status,"check_unavailable");
    assert.equal(timeout.findings[0].severity,"review");
});
test("group console diagnoses invalid saved drafts and displays AST findings in proposals",async()=>{
    const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";let seq=0;
    const ctx=text=>({chat,sender,sessionId:"diagnose-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text});
    const router=createConsoleRouter({enabled:true,generateCode:async()=>({source:'module.exports={name:"example",execute:async ctx=>{ctx.reply("ok");}};',summary:"Fixture"})});
    try{
        await router.handle(ctx("7console shell on"));
        const p=await router.handle(ctx("\\ ai new "+name+"\nCrie exemplo"));
        assert.match(p.text,/reply_not_awaited/);
        const id=/confirmar alteracao ([a-f0-9]{32})/.exec(p.text)[1];
        assert.match((await router.handle(ctx("confirmar alteracao "+id))).text,/Rascunho atualizado/);
        assert.match((await router.handle(ctx("\\ ai diagnose "+name))).text,/reply_not_awaited/);
        await router.handle(ctx("\\ new src/commands/member/broken.js\nmodule.exports = ;"));
        assert.match((await router.handle(ctx("\\ ai diagnose src/commands/member/broken.js"))).text,/node_syntax_error/);
    }finally{await router.handle(ctx("7console close"));}
});
