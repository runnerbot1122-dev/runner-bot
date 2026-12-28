"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {analyzeManifest,proposeDependency}=require("../src/utils/aiDependencyManager");
const source=JSON.stringify({type:"commonjs",scripts:{test:"node --test"},dependencies:{axios:"^1.2.3",legacy:"github:org/repo",fixed:"1.0.0"},devDependencies:{example:"2.0.0"}});
const expectedHash=analyzeManifest(source).manifestHash;
test("analyzes actual repository manifest without installation",()=>{
    const real=fs.readFileSync(path.join(__dirname,"../package.json"),"utf8");
    const result=analyzeManifest(real);
    assert.equal(result.moduleType,"commonjs");
    assert.ok(result.dependencies.some(d=>d.name===require("../src/utils/aiProjectContext").projectContext().dependencies.whatsappSdk.package));
    assert.ok(result.dependencies.some(d=>d.kind==="external_or_alias"));
});
test("proposal preserves scripts and unrelated dependencies and pins exact version",()=>{
    const p=proposeDependency(source,{name:"axios",version:"2.0.0",expectedHash});
    const d=JSON.parse(p.proposedSource);
    assert.equal(d.dependencies.axios,"2.0.0");
    assert.equal(d.dependencies.legacy,"github:org/repo");
    assert.deepEqual(d.scripts,JSON.parse(source).scripts);
    assert.equal(p.previous,"^1.2.3");assert.equal(p.lockfileUpdated,false);assert.equal(p.requiresReview,true);
    assert.notEqual(p.originalHash,p.proposedHash);
    assert.equal(JSON.parse(source).dependencies.axios,"^1.2.3");
});
test("new scoped dev dependency is a proposal only",()=>{
    const p=proposeDependency(source,{name:"@example/tool",version:"1.2.3",section:"devDependencies",expectedHash});
    assert.equal(p.previous,null);assert.equal(JSON.parse(p.proposedSource).devDependencies["@example/tool"],"1.2.3");
});
test("rejects stale hashes, external specs and cross-section conflicts",()=>{
    for(const version of ["latest","^1.2.3","https://example.org/pkg","1.2.3;echo x"])assert.throws(()=>proposeDependency(source,{name:"axios",version,expectedHash}),/invalid_proposal/);
    assert.throws(()=>proposeDependency(source,{name:"constructor",version:"1.0.0",expectedHash}),/invalid_proposal/);
    assert.throws(()=>proposeDependency(source,{name:"axios",version:"1.0.0",expectedHash:"old"}),/manifest_conflict/);
    assert.throws(()=>proposeDependency(source,{name:"legacy",version:"1.0.0",expectedHash}),/manual_review_required/);
    assert.throws(()=>proposeDependency(source,{name:"example",version:"1.0.0",expectedHash}),/section_conflict/);
    assert.throws(()=>proposeDependency(source,{name:"fixed",version:"1.0.0",expectedHash}),/no_change/);
});
test("rejects malformed and excessive manifests",()=>{
    for(const bad of ["[]",'{"dependencies":[]}','{"dependencies":{"x":42}}',"x".repeat(65537)])assert.throws(()=>analyzeManifest(bad));
});
