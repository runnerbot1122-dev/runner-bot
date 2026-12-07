"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createConsole}=require("../src/utils/aiDeveloperConsole");
const {createProtocol}=require("../src/utils/aiWorkerProtocol");
const {runConsoleDraft}=require("../scripts/ai-console-runner");
const {normalizeResult,formatResult}=require("../src/utils/aiConsoleResult");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,sessionId:"test",isOwner:true,isGroup:false,message:{key:{id:"a",remoteJid:chat,fromMe:false}}};
function confirmed(source){
    const c=createConsole({enablePython:true});
    const p=c.propose({...ctx,text:"~ "+source});
    const d=c.confirm({...ctx,message:{key:{...ctx.message.key,id:"b"}},text:"confirmar "+p.id},p.id);
    assert.equal(d.language,"python");assert.equal(d.source,source);
    return d;
}
test("Python proposals require explicit trusted enablement and preserve source",()=>{
    assert.throws(()=>createConsole().propose({...ctx,text:"~ print(5)"}),/runtime_unavailable/);
    const d=confirmed("print(sum([1, 2, 3]))\n");
    assert.equal(d.hash,crypto.createHash("sha256").update(d.source).digest("hex"));
    assert.throws(()=>createConsole({enablePython:true}).propose({...ctx,isOwner:false,text:"~ print(5)"}),/forbidden/);
    assert.throws(()=>createConsole({enablePython:true}).propose({...ctx,text:"\\ pwd"}),/runtime_unavailable/);
});
test("authenticated worker message retains Python language",()=>{
    const key=crypto.randomBytes(32),client=createProtocol({key,now:()=>1000}),worker=createProtocol({key,now:()=>1000});
    const d=confirmed("print(42)"),request=client.request(d);
    assert.deepEqual(worker.accept(request.wire),{...d,id:request.id});
    const result=client.receive(worker.respond(request.id,{status:"passed",exitCode:0,output:"42\n"}));
    assert.equal(result.output,"42\n");
});
test("modified Python drafts are rejected before container startup",async()=>{
    const d=confirmed("print(42)");
    await assert.rejects(runConsoleDraft({...d,source:"print(43)"}),/draft_conflict/);
});
const enabled=process.env.AI_DEV_CONTAINER_RUNNER==="1";
test("Python runs a standard library calculation in the isolated container",{skip:!enabled},async()=>{
    const r=await runConsoleDraft(confirmed("import statistics\nprint(statistics.mean([10,20,30]))"));
    assert.equal(r.status,"passed",r.output);assert.equal(r.exitCode,0);assert.equal(r.output.trim(),"20");
    assert.equal(normalizeResult(r).output.trim(),"20");
    assert.match(formatResult(r,"python"),/Developer Console — Python/);
});
test("Python reports exceptions without reporting success",{skip:!enabled},async()=>{
    const r=await runConsoleDraft(confirmed("raise ValueError('example')"));
    assert.equal(r.status,"failed",r.output);assert.equal(r.exitCode,1);assert.match(r.output,/ValueError: example/);
});
test("Python container is unprivileged and has no mounted production credentials",{skip:!enabled},async()=>{
    const r=await runConsoleDraft(confirmed("import os\nassert os.getuid() == 65534\nassert 'BOT_GITHUB_READ_TOKEN' not in os.environ\nassert not os.path.exists('/var/run/docker.sock')\nprint('isolated')"));
    assert.equal(r.status,"passed",r.output);assert.equal(r.output.trim(),"isolated");
});
