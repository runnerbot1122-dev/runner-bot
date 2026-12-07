"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createWorkspace}=require("../src/utils/aiWorkspace");
test("workspace edits are isolated and disposable",async()=>{
    const a=await createWorkspace(),b=await createWorkspace();
    try{
        await a.write("src/ping.js","const x=1;");
        await a.write("src/ping.js","const x=2;");
        assert.equal(await a.read("src/ping.js"),"const x=2;");
        await assert.rejects(b.read("src/ping.js"),/unknown_file/);
        assert.equal((await a.list()).length,1);
    }finally{await a.close();await b.close();}
    await assert.rejects(a.list(),/closed_workspace/);
});
test("workspace rejects traversal, hidden files and oversized content",async()=>{
    const w=await createWorkspace();
    try{
        for(const name of ["../a.js","/tmp/a.js",".env","src/../a.js","a\\b.js","a.sh"])await assert.rejects(w.write(name,"x"),/invalid_path/);
        await assert.rejects(w.write("a.js","x".repeat(65537)),/invalid_content/);
        for(let i=0;i<32;i++)await w.write("f"+i+".js","x");
        await assert.rejects(w.write("extra.js","x"),/file_limit/);
    }finally{await w.close();}
});
