"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {createGitOperations}=require("../scripts/ai-git-operations");
test("reads real commit history, branches and eligible changes without mutation",async()=>{
    const repository=await fs.mkdtemp(path.join(os.tmpdir(),"agent-git-fixture-"));
    const git=(...args)=>execFileSync("git",["-C",repository,...args],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
    try{
        git("init","-q","-b","development");git("config","user.name","Fixture");git("config","user.email","fixture@example.invalid");
        await fs.writeFile(path.join(repository,"package.json"),'{"name":"fixture"}');
        git("add",".");git("commit","-qm","first");
        const base=git("rev-parse","HEAD");git("branch","baseline");
        await fs.writeFile(path.join(repository,"package.json"),'{"name":"updated"}');
        await fs.mkdir(path.join(repository,"src/sessions"),{recursive:true});
        await fs.writeFile(path.join(repository,"src/sessions/fixture.json"),"excluded");
        git("add",".");git("commit","-qm","second");
        const target=git("rev-parse","HEAD");
        const ops=createGitOperations({repository});
        assert.equal((await ops.head()).commit,target);
        assert.deepEqual((await ops.branches()).branches,[{name:"baseline",commit:base},{name:"development",commit:target}]);
        assert.deepEqual((await ops.history(target)).commits,[target,base]);
        const result=await ops.compare(base,target);
        assert.deepEqual(result.changes,[{status:"M",name:"package.json"}]);
        assert.equal(result.omitted,1);assert.equal(result.readOnly,true);
        assert.equal(git("rev-parse","HEAD"),target);assert.equal(git("status","--porcelain"),"");
        for(const value of ["HEAD","--help","../x","a".repeat(39)])await assert.rejects(ops.history(value),/invalid_commit/);
        await assert.rejects(ops.history(target,31),/invalid_limit/);
    }finally{await fs.rm(repository,{recursive:true,force:true});}
});
test("reads actual development checkout",async()=>{
    const repository=path.resolve(__dirname,"..");
    const ops=createGitOperations({repository});
    const {commit}=await ops.head();
    assert.match(commit,/^[a-f0-9]{40}$/);
    assert.equal((await ops.history(commit,1)).commits[0],commit);
    assert.deepEqual((await ops.compare(commit,commit)).changes,[]);
});
