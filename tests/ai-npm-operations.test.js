"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {inspectNpmProject}=require("../src/utils/aiNpmOperations");
const manifest=JSON.stringify({dependencies:{example:"^1.0.0",other:"github:org/repo"}});
const lock={lockfileVersion:3,packages:{"":{dependencies:{example:"^1.0.0",other:"github:org/repo"}},"node_modules/example":{version:"1.2.0",resolved:"https://registry.npmjs.org/example/-/example-1.2.0.tgz",integrity:"sha512-YWJj",hasInstallScript:true,engines:{node:">=22"}},"node_modules/other":{version:"2.0.0",resolved:"git+https://github.com/org/repo.git",link:true}}};
test("lists locked direct versions and supply-chain review indicators",()=>{
    const r=inspectNpmProject(manifest,JSON.stringify(lock));
    assert.equal(r.rootMatches,true);assert.equal(r.direct[0].lockedVersion,"1.2.0");
    assert.deepEqual(r.summary,{packages:2,externalOrUnknown:1,withoutStrongIntegrity:1,installScripts:1,nodeRequirements:1,links:1});
    assert.equal(r.installed,false);assert.equal(r.requiresReview,true);
});
test("detects stale manifest and extra root dependency",()=>{
    const changed=JSON.stringify({dependencies:{example:"2.0.0"}});
    const r=inspectNpmProject(changed,JSON.stringify(lock));
    assert.equal(r.rootMatches,false);assert.equal(r.mismatch.length,2);
});
test("rejects malformed and oversized lockfiles",()=>{
    for(const s of ["[]",'{"lockfileVersion":2}', '{"lockfileVersion":3,"packages":{"":null}}',"x".repeat(2097153)])assert.throws(()=>inspectNpmProject(manifest,s));
});
test("inspects actual repository lockfile without installation",()=>{
    const root=path.resolve(__dirname,"..");
    const r=inspectNpmProject(fs.readFileSync(path.join(root,"package.json"),"utf8"),fs.readFileSync(path.join(root,"package-lock.json"),"utf8"));
    assert.equal(r.rootMatches,true,JSON.stringify(r.mismatch));
    assert.ok(r.direct.some(d=>d.name==="@whiskeysockets/baileys"&&d.lockedVersion==="6.7.24"));
    assert.ok(r.summary.externalOrUnknown>0);
    assert.ok(r.summary.packages>r.direct.length);
});
