"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {createProjectTools}=require("../src/utils/aiProjectTools");
const {createProjectTerminal}=require("../scripts/ai-project-terminal");
const {buildGeminiTools}=require("../src/utils/aiFunctionCalling");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,sessionId:"test",isOwner:true,isGroup:false,message:{key:{id:"a",remoteJid:chat,fromMe:false}}};
const call=view=>({name:"query_development_project",arguments:{view}});
test("provider schema exposes only structured read-only diagnostics",()=>{
    const tools=createProjectTools(ctx,{terminal:{execute:async()=>{throw Error("unexpected");}}});
    const decl=tools.list(ctx);
    const provider=buildGeminiTools(decl);
    assert.equal(provider.length,1);
    assert.deepEqual(provider[0].parameters.properties.view.enum,["info","files","head","branches","history","dependencies","dependency_review"]);
    assert.deepEqual(tools.list({...ctx,isOwner:false}),[]);
    assert.deepEqual(tools.list({...ctx,sessionId:"other"}),[]);
});
test("rejects forged scope, arbitrary commands and model identity arguments before dispatch",async()=>{
    let calls=0;
    const tools=createProjectTools(ctx,{terminal:{execute:async()=>{calls++;}}});
    await assert.rejects(tools.execute({...ctx,isGroup:true},call("info")),/forbidden/);
    await assert.rejects(tools.execute({...ctx,sender:"456@s.whatsapp.net"},call("info")),/forbidden/);
    for(const r of [call("test core"),call("info; ls"),call("constructor"),{...call("info"),arguments:{view:"info",chat:"other"}},{name:"run_shell",arguments:{}}])await assert.rejects(tools.execute(ctx,r));
    assert.equal(calls,0);
});
test("structured tool requests reach actual project controller without model access to terminal",async()=>{
    const repository=path.resolve(__dirname,"..");
    const commit=execFileSync("git",["-C",repository,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
    const terminal=await createProjectTerminal(ctx,{repository,commit});
    try{
        const tools=createProjectTools(ctx,{terminal});
        for(const view of ["info","files","head","branches","history","dependencies","dependency_review"]){
            const r=await tools.execute(ctx,call(view));
            assert.equal(r.commit,commit);assert.equal(r.status,"completed");assert.equal(r.outputTrusted,false);
        }
        assert.ok((await tools.execute(ctx,call("dependencies"))).output.includes(require("../src/utils/aiProjectContext").projectContext().dependencies.whatsappSdk.package+"@"+require("../src/utils/aiProjectContext").projectContext().dependencies.whatsappSdk.lockedVersion));
    }finally{await terminal.close(ctx);}
});
test("rejects unconfirmed output and concurrent requests",async()=>{
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    const tools=createProjectTools(ctx,{terminal:{execute:async()=>{await gate;return {status:"passed"};}}});
    const first=tools.execute(ctx,call("info"));
    try{await assert.rejects(tools.execute(ctx,call("info")),/busy/);}
    finally{release();await assert.rejects(first,/unconfirmed_result/);}
});
