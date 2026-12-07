"use strict";
// Dedicated development/CI host only. Do not import into the WhatsApp process.
const crypto=require("node:crypto");
const {runProjectTests,PROJECT_FILES,PROJECT_TESTS}=require("./ai-test-runner");
async function testProjectSnapshot(snapshot){
    if(!snapshot||!/^[a-f0-9]{40}$/.test(snapshot.commit)||typeof snapshot.list!=="function"||typeof snapshot.read!=="function")throw Error("invalid_snapshot");
    const manifest=new Map(snapshot.list().map(e=>[e.name,e]));
    const files=[];
    for(const name of PROJECT_FILES){
        const entry=manifest.get(name);
        if(!entry)throw Error("missing_project_file");
        const source=await snapshot.read(name);
        if(typeof source!=="string"||Buffer.byteLength(source)!==entry.bytes||crypto.createHash("sha256").update(source,"utf8").digest("hex")!==entry.sha256)throw Error("snapshot_conflict");
        files.push({name,source});
    }
    const result=await runProjectTests(files);
    return Object.freeze({...result,commit:snapshot.commit,suite:"workspace-core",tests:[...PROJECT_TESTS],fullSuite:false});
}
module.exports={testProjectSnapshot};
