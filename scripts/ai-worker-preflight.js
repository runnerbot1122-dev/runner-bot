"use strict";
// Dedicated disposable worker host only. No WhatsApp credentials, no live bot.
const {runDraftTests,runPythonDraft}=require("./ai-test-runner");
const assert=require("node:assert/strict");
async function main(){
    if(process.env.AI_DEV_CONTAINER_RUNNER!=="1")throw Error("runner_disabled");
    const source=[
        'const assert=require("node:assert/strict");',
        'const fs=require("node:fs");',
        'const os=require("node:os");',
        'assert.equal(process.getuid(),65534);',
        'assert.ok(Object.keys(os.networkInterfaces()).every(x=>x==="lo"));',
        'assert.equal(process.env.AI_WORKER_PREFLIGHT_SENTINEL,undefined);',
        'assert.equal(fs.existsSync("/var/run/docker.sock"),false);',
        'assert.throws(()=>fs.writeFileSync("/worker-preflight","x"));',
        'fs.writeFileSync("/tmp/preflight-ok","ok");',
        'assert.equal(fs.readFileSync("/tmp/preflight-ok","utf8"),"ok");',
        'console.log("JS_PREFLIGHT_OK");'
    ].join("\n");
    process.env.AI_WORKER_PREFLIGHT_SENTINEL="fixed-nonsecret-test";
    try{
        const js=await runDraftTests(source,'const test=require("node:test");test("isolation",()=>require("./source.cjs"));');
        assert.equal(js.status,"passed");
        assert.ok(js.output.includes("JS_PREFLIGHT_OK"));
        console.log("PASS: JavaScript isolation");
        const py=await runPythonDraft('import os, socket\nassert os.getuid() == 65534\nassert all(name == "lo" for _, name in socket.if_nameindex())\nassert "AI_WORKER_PREFLIGHT_SENTINEL" not in os.environ\nassert not os.path.exists("/var/run/docker.sock")\nwith open("/tmp/preflight-ok", "w") as f: f.write("ok")\nprint("PY_PREFLIGHT_OK")');
        assert.equal(py.status,"passed");
        assert.ok(py.output.includes("PY_PREFLIGHT_OK"));
        console.log("PASS: Python isolation");
        const failed=await runDraftTests('throw Error("fixed test failure");','const test=require("node:test");test("failure",()=>require("./source.cjs"));');
        assert.equal(failed.status,"failed");
        console.log("PASS: error classification");
        const capped=await runPythonDraft('print("x"*40000)');
        assert.equal(capped.status,"output_limit");
        console.log("PASS: output limit");
        const timeout=await runPythonDraft('import time\ntime.sleep(30)');
        assert.equal(timeout.status,"timeout");
        console.log("PASS: timeout and cleanup");
        console.log("PREFLIGHT_OK");
    }finally{delete process.env.AI_WORKER_PREFLIGHT_SENTINEL;}
}
if(require.main===module)main().catch(()=>{console.error("PREFLIGHT_FAILED: check Docker availability, image provisioning and runner isolation.");process.exitCode=1;});
module.exports={main};
