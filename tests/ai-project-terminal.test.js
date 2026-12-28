"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {createProjectTerminal,parseTerminal}=require("../scripts/ai-project-terminal");
const repository=path.resolve(__dirname,"..");
const commit=execFileSync("git",["-C",repository,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,sessionId:"test",isOwner:true,isGroup:false,message:{key:{id:"a",remoteJid:chat,fromMe:false}}};
const request=text=>({...ctx,text});
test("terminal accepts only supported operations and exact comparison commits",()=>{
    assert.deepEqual(parseTerminal("\\ git compare "+commit),{command:"git compare",target:commit});
    for(const s of ["\\ npm install x","\\ npm test","\\ git push","\\ git log --all","\\ project files; ls","\\ git compare HEAD","\\ npm list "+commit,"\\ project info\n"])assert.throws(()=>parseTerminal(s),/invalid_terminal_request/);
});
test("unified terminal uses the same snapshot for Git, npm and project queries",async()=>{
    const terminal=await createProjectTerminal(ctx,{repository,commit});
    try{
        for(const cmd of ["project info","project files","git head","git branches","git log","git compare "+commit,"npm list","npm inspect"]){
            const r=await terminal.execute(request("\\ "+cmd));
            assert.equal(r.status,"passed",r.output);assert.equal(r.commit,commit);assert.equal(r.outputTrusted,false);
        }
        assert.ok((await terminal.execute(request("\\ npm list"))).output.includes(require("../src/utils/aiProjectContext").projectContext().dependencies.whatsappSdk.package+"@"+require("../src/utils/aiProjectContext").projectContext().dependencies.whatsappSdk.lockedVersion));
        await assert.rejects(terminal.execute({...request("\\ npm list"),isOwner:false}),/forbidden/);
        await assert.rejects(terminal.execute({...request("\\ npm list"),sessionId:"other"}),/forbidden/);
        await assert.rejects(terminal.close({...ctx,isOwner:false}),/forbidden/);
    }finally{await terminal.close(ctx);}
    await assert.rejects(terminal.execute(request("\\ project info")),/closed_terminal/);
});
test("test request integrates the runner contract and prevents simultaneous operations",async()=>{
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    const terminal=await createProjectTerminal(ctx,{repository,commit,runTests:async snapshot=>{
        assert.equal(snapshot.commit,commit);await gate;
        return {commit,suite:"workspace-core",fullSuite:false,status:"passed",exitCode:0,output:"fixture result"};
    }});
    try{
        const p=terminal.execute(request("\\ test core"));
        try{
            await assert.rejects(terminal.execute(request("\\ project info")),/busy/);
            await assert.rejects(terminal.close(ctx),/busy/);
        }finally{release();const r=await p;assert.match(r.output,/não npm test completo/);}
    }finally{await terminal.close(ctx);}
});
test("real Docker test through unified terminal",{skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1"},async()=>{
    const terminal=await createProjectTerminal(ctx,{repository,commit});
    try{
        const r=await terminal.execute(request("\\ test core"));
        assert.equal(r.status,"passed",r.output);assert.match(r.output,/# pass 5\b/);
    }finally{await terminal.close(ctx);}
});
