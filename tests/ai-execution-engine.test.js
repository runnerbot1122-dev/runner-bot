"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {checkSource}=require("../src/utils/aiExecutionEngine");
const {createWorkspace}=require("../src/utils/aiWorkspace");
test("checks proposed workspace source without running it",async()=>{
    const w=await createWorkspace();
    try{
        await w.write("draft.js",'throw Error("not executed");');
        assert.equal((await checkSource(await w.read("draft.js"))).status,"passed");
        await w.write("draft.js","const =");
        const r=await checkSource(await w.read("draft.js"));
        assert.equal(r.status,"failed");assert.match(r.output,/SyntaxError/);
    }finally{await w.close();}
});
test("rejects invalid or oversized source",async()=>{
    await assert.rejects(checkSource({}),/invalid_source/);
    await assert.rejects(checkSource("x".repeat(65537)),/invalid_source/);
});
test("bounds concurrent checks",async()=>{
    const a=checkSource("const a=1"),b=checkSource("const b=2");
    await assert.rejects(checkSource("const c=3"),/busy/);
    await Promise.all([a,b]);
});
