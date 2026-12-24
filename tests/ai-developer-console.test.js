"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {parseConsole,createConsole}=require("../src/utils/aiDeveloperConsole");
const {runConsoleDraft}=require("../scripts/ai-console-runner");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,sessionId:"test",isOwner:true,isGroup:false,message:{key:{id:"a",remoteJid:chat,fromMe:false}},text:"$ console.log(2+3);"};
function confirmation(p,override={}){return {...ctx,message:{key:{...ctx.message.key,id:"b"}},text:"confirmar "+p.id,...override};}
test("recognizes explicit console prefix and preserves JavaScript source",()=>{
    assert.deepEqual(parseConsole("$ console.log(5);\n"),{language:"javascript",source:"console.log(5);\n"});
    assert.equal(parseConsole("preço $ 5"),null);assert.equal(parseConsole("$5"),null);
    assert.equal(parseConsole("~ print(5)").language,"python");
    assert.equal(parseConsole("\\ pwd").language,"shell");
});
test("only private owner can propose; unavailable languages fail closed",()=>{
    const c=createConsole();
    assert.throws(()=>c.propose({...ctx,isOwner:false}),/forbidden/);
    assert.throws(()=>c.propose({...ctx,isGroup:true}),/forbidden/);
    assert.throws(()=>c.propose({...ctx,text:"~ print(5)"}),/runtime_unavailable/);
    assert.throws(()=>c.propose({...ctx,text:"$ "+"x".repeat(16385)}),/invalid_source/);
});
test("one-time confirmation binds owner, session, source and fresh message",()=>{
    const c=createConsole(),p=c.propose(ctx);
    assert.throws(()=>c.propose(ctx),/pending_confirmation/);
    assert.throws(()=>c.confirm(confirmation(p,{sessionId:"other"}),p.id),/invalid_confirmation/);
    assert.throws(()=>c.confirm(confirmation(p,{message:ctx.message}),p.id),/invalid_confirmation/);
    assert.throws(()=>c.confirm(confirmation(p,{text:"ok"}),p.id),/invalid_confirmation/);
    const d=c.confirm(confirmation(p),p.id);
    assert.equal(d.hash,p.hash);assert.equal(d.source,"console.log(2+3);");
    assert.throws(()=>c.confirm(confirmation(p),p.id),/invalid_confirmation/);
});
test("expiration and cancellation revoke proposals",()=>{
    let time=0;const c=createConsole({now:()=>time});const p=c.propose(ctx);
    time=60000;assert.throws(()=>c.confirm(confirmation(p),p.id),/invalid_confirmation/);
    const q=c.propose(ctx);assert.equal(c.cancel(ctx,q.id),true);
    assert.throws(()=>c.confirm(confirmation(q),q.id),/invalid_confirmation/);
});
test("console worker rejects modified source before running",async()=>{
    const c=createConsole(),p=c.propose(ctx),d=c.confirm(confirmation(p),p.id);
    await assert.rejects(runConsoleDraft({...d,source:"console.log(99)"}),/draft_conflict/);
});
test("confirmed JavaScript prints output in isolated development container",{skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1"},async()=>{
    const c=createConsole(),p=c.propose(ctx),d=c.confirm(confirmation(p),p.id);
    const r=await runConsoleDraft(d);assert.equal(r.status,"passed",r.output);assert.match(r.output,/# 5/);
});
