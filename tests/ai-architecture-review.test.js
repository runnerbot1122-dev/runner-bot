"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {analyzeDraft,formatArchitecture}=require("../src/utils/aiArchitectureReview");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const name="src/commands/member/example.js";
test("recognizes actual project helper and command contract without evaluating source",()=>{
    const ping="src/commands/member/ping.js";
    const r=analyzeDraft(ping,fs.readFileSync(path.resolve(__dirname,"..",ping),"utf8"));
    assert.ok(r.warnings.some(w=>w.code==="internal_reference_review"&&w.reference==="../../utils/fonteNYX"));
    assert.ok(r.warnings.some(w=>w.code==="existing_path"));
    assert.equal(r.executed,false);
    assert.equal(r.complete,false);
    assert.equal(r.warnings.some(w=>w.code==="execute_unverified"),false);
});
test("reports missing references, declared dependencies and unreviewed context fields",()=>{
    const source='const a=require("../../utils/missing_ai_fixture"); const b=require("not-a-real-ai-fixture"); const c=require("axios"); const d=require("node:path"); module.exports={name:"example",execute:async ctx=>ctx.unknownMethod()};';
    const r=analyzeDraft(name,source);
    for(const code of ["internal_reference_unverified","dependency_undeclared","dependency_review","builtin_review","context_unreviewed"])assert.ok(r.warnings.some(w=>w.code===code),code);
    assert.equal(r.status,"review_required");
    assert.match(formatArchitecture(r),/não é validação funcional/);
});
test("recognizes simple command and labels incomplete structural findings",()=>{
    const r=analyzeDraft(name,'module.exports={name:"example",description:"Example",execute:async ctx=>{await ctx.reply("ok");}};');
    assert.equal(r.status,"no_obvious_findings");
    const incomplete=analyzeDraft(name,"module.exports=42;");
    assert.ok(incomplete.warnings.some(w=>w.code==="export_unverified"));
    assert.throws(()=>analyzeDraft("../../config/config.js",""),/invalid_source/);
});
test("console presents findings on model proposals and saved drafts in groups",async()=>{
    const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";let seq=0;
    const ctx=text=>({chat,sender,sessionId:"architecture-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text});
    const router=createConsoleRouter({enabled:true,generateCode:async()=>({source:"module.exports=42;",summary:"Fixture"})});
    try{
        await router.handle(ctx("7console shell on"));
        const p=await router.handle(ctx("\\ ai new "+name+"\nCrie um exemplo"));
        assert.match(p.text,/export_unverified/);
        const id=/confirmar alteracao ([a-f0-9]{32})/.exec(p.text)[1];
        await router.handle(ctx("confirmar alteracao "+id));
        assert.match((await router.handle(ctx("\\ ai inspect "+name))).text,/export_unverified/);
    }finally{await router.handle(ctx("7console close"));}
});
