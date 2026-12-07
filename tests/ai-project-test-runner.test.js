"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {createProjectSnapshot}=require("../scripts/ai-project-workspace");
const {testProjectSnapshot}=require("../scripts/ai-project-test-runner");
const {runProjectTests,PROJECT_FILES}=require("../scripts/ai-test-runner");
test("project runner rejects missing, duplicated and unapproved paths before execution",async()=>{
    await assert.rejects(runProjectTests([]),/invalid_project/);
    const files=PROJECT_FILES.map(name=>({name,source:"x"}));
    await assert.rejects(runProjectTests(files.map((f,i)=>i===0?{...f,name:"../a.js"}:f)),/invalid_project/);
    await assert.rejects(runProjectTests(files.map((f,i)=>i===0?files[1]:f)),/invalid_project/);
    await assert.rejects(testProjectSnapshot({commit:"a".repeat(40),list:()=>[],read:async()=>""}),/missing_project_file/);
    await assert.rejects(testProjectSnapshot({commit:"a".repeat(40),list:()=>PROJECT_FILES.map(name=>({name,bytes:1,sha256:"0".repeat(64)})),read:async()=>"x"}),/snapshot_conflict/);
});
test("executes real selected project tests from exact commit in Docker",{skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1"},async()=>{
    const repository=path.resolve(__dirname,"..");
    const commit=execFileSync("git",["-C",repository,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
    const snapshot=await createProjectSnapshot({repository,commit});
    try{
        const r=await testProjectSnapshot(snapshot);
        assert.equal(r.commit,commit);
        assert.equal(r.fullSuite,false);
        assert.equal(r.status,"passed",r.output);
        assert.equal(r.exitCode,0);
        assert.match(r.output,/# pass 5\b/);
        assert.match(r.output,/# fail 0\b/);
    }finally{await snapshot.close();}
});
