"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {runDraftTests}=require("../scripts/ai-test-runner");
const enabled=process.env.AI_DEV_CONTAINER_RUNNER==="1";
test("rejects invalid or excessive input before launching a container",async()=>{
    await assert.rejects(runDraftTests(null,"x"),/invalid_source/);
    await assert.rejects(runDraftTests("x".repeat(65537),"x"),/invalid_source/);
});
test("runner disabled by default outside development host",{skip:enabled},async()=>{
    await assert.rejects(runDraftTests("module.exports=1;","const x=1;"),/runner_disabled/);
});
test("executes actual isolated functional test",{skip:!enabled},async()=>{
    const r=await runDraftTests("module.exports=(a,b)=>a+b;",'const test=require("node:test");const assert=require("node:assert/strict");test("sum",()=>assert.equal(require("./source.cjs")(2,3),5));');
    assert.equal(r.status,"passed",r.output);assert.equal(r.exitCode,0);
    assert.match(r.output,/# pass 1/);
});
test("reports a real assertion failure",{skip:!enabled},async()=>{
    const r=await runDraftTests("module.exports=2;",'const test=require("node:test");const assert=require("node:assert/strict");test("value",()=>assert.equal(require("./source.cjs"),3));');
    assert.equal(r.status,"failed",r.output);assert.equal(r.exitCode,1);
    assert.match(r.output,/# fail 1/);
});
test("container has unprivileged user, read-only root and no injected bot credentials",{skip:!enabled},async()=>{
    const r=await runDraftTests("module.exports=1;",'const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");test("isolation",()=>{assert.equal(process.getuid(),65534);assert.equal(process.env.BOT_GITHUB_READ_TOKEN,undefined);assert.throws(()=>fs.writeFileSync("/probe","x"));assert.equal(fs.existsSync("/var/run/docker.sock"),false);});');
    assert.equal(r.status,"passed",r.output);
});
