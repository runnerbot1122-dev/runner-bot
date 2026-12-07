"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {createProjectSnapshot,eligible}=require("../scripts/ai-project-workspace");
test("snapshot policy excludes runtime data, private configuration and unsafe paths",()=>{
    for(const n of ["src/sessions/a.json","src/database/storage/users.json","src/config/config.js",".env","src/utils/credentials.js","../x.js","node_modules/a.js","src/.git/x.js"])assert.equal(eligible(n),false,n);
    for(const n of ["package.json","package-lock.json","src/commands/member/ping.js","tests/ai.test.js"])assert.equal(eligible(n),true,n);
});
test("materializes only eligible regular files from the chosen Git commit",async()=>{
    const repo=await fs.mkdtemp(path.join(os.tmpdir(),"agent-project-fixture-"));
    const git=(...args)=>execFileSync("git",["-C",repo,...args],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
    let snapshot;
    try{
        git("init","-q");git("config","user.name","Fixture");git("config","user.email","fixture@example.invalid");
        for(const [name,source] of Object.entries({"package.json":'{"name":"fixture"}',"src/commands/member/ping.js":"module.exports=1;","src/config/private.js":"private","src/sessions/auth.json":"session","src/database/storage/users.json":"data",".env":"secret"})){
            await fs.mkdir(path.dirname(path.join(repo,name)),{recursive:true});await fs.writeFile(path.join(repo,name),source);
        }
        await fs.symlink("ping.js",path.join(repo,"src/commands/member/link.js"));
        git("add",".");git("commit","-qm","fixture");
        const commit=git("rev-parse","HEAD");
        await fs.writeFile(path.join(repo,"src/commands/member/ping.js"),"module.exports=2;");
        await fs.writeFile(path.join(repo,"src/commands/member/untracked.js"),"untracked");
        snapshot=await createProjectSnapshot({repository:repo,commit});
        assert.equal(snapshot.commit,commit);
        assert.deepEqual(snapshot.list().map(e=>e.name),["package.json","src/commands/member/ping.js"]);
        assert.equal(await snapshot.read("src/commands/member/ping.js"),"module.exports=1;");
        await assert.rejects(snapshot.read("src/sessions/auth.json"),/unknown_file/);
        await assert.rejects(snapshot.read("src/commands/member/link.js"),/unknown_file/);
        await assert.rejects(createProjectSnapshot({repository:repo,commit:"HEAD"}),/invalid_snapshot_request/);
        await snapshot.close();await assert.rejects(snapshot.read("package.json"),/closed_snapshot/);
    }finally{if(snapshot)await snapshot.close();await fs.rm(repo,{recursive:true,force:true});}
});
test("materializes actual development checkout",{skip:process.env.AI_PROJECT_SNAPSHOT_CI!=="1"},async()=>{
    const repository=path.resolve(__dirname,"..");
    const commit=execFileSync("git",["-C",repository,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
    const snapshot=await createProjectSnapshot({repository,commit});
    try{
        assert.ok(snapshot.list().some(e=>e.name==="src/commands/member/ping.js"));
        assert.ok(snapshot.list().some(e=>e.name==="package-lock.json"));
        assert.ok(snapshot.list().every(e=>eligible(e.name)));
        assert.ok(JSON.parse(await snapshot.read("package.json")).scripts.test);
    }finally{await snapshot.close();}
});
