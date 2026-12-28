"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {inspectNpmProject,inspectNpmSnapshot}=require("../src/utils/aiNpmOperations");
const manifest=JSON.stringify({dependencies:{example:"^1.0.0",other:"github:org/repo"}});
const lock={lockfileVersion:3,packages:{"":{dependencies:{example:"^1.0.0",other:"github:org/repo"}},"node_modules/example":{version:"1.2.0",resolved:"https://registry.npmjs.org/example/-/example-1.2.0.tgz",integrity:"sha512-"+Buffer.alloc(64).toString("base64"),hasInstallScript:true,engines:{node:">=22"}},"node_modules/other":{version:"2.0.0",resolved:"git+https://github.com/org/repo.git",link:true}}};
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
    assert.ok(r.direct.some(d=>d.name===require("../src/utils/aiProjectContext").projectContext().dependencies.whatsappSdk.package&&d.lockedVersion===require("../src/utils/aiProjectContext").projectContext().dependencies.whatsappSdk.lockedVersion));
    assert.ok(r.summary.externalOrUnknown>0);
    assert.ok(r.summary.packages>r.direct.length);
});

test("snapshot inspection verifies manifest and lockfile hashes",async()=>{
    const crypto=require("node:crypto");
    const files={"package.json":manifest,"package-lock.json":JSON.stringify(lock)};
    const snapshot={commit:"a".repeat(40),list:()=>Object.entries(files).map(([name,s])=>({name,bytes:Buffer.byteLength(s),sha256:crypto.createHash("sha256").update(s).digest("hex")})),read:async name=>files[name]};
    assert.equal((await inspectNpmSnapshot(snapshot)).commit,snapshot.commit);
    await assert.rejects(inspectNpmSnapshot({...snapshot,read:async()=>""}),/snapshot_conflict/);
});
