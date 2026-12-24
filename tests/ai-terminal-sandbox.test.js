"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {runCheck,formatCheck}=require("../src/utils/aiTerminalSandbox");
const {createRegistry,getRegistry}=require("../src/utils/aiCommandRegistry");
const {directCall,createAgent}=require("../src/utils/aiFunctionCalling");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",sock:{},message:{key:{id:"1",remoteJid:chat,fromMe:false}}};
test("real subprocess checks reviewed files without executing them",async()=>{
    for(const target of ["ping","menu","menuia","fig"]){
        const result=await runCheck(ctx,target);
        assert.equal(result.status,"passed");assert.equal(result.exitCode,0);
        assert.match(result.sha256,/^[a-f0-9]{64}$/);assert.match(formatCheck(result),/node --check/);
    }
});
test("syntax failure is real and valid throwing code is not executed",async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),"check-fixture-"));
    try{
        const dir=path.join(root,"src/commands/member");await fs.mkdir(dir,{recursive:true});
        const file=path.join(dir,"ping.js");
        await fs.writeFile(file,"const =");
        const bad=await runCheck(ctx,"ping",{root});
        assert.equal(bad.status,"failed");assert.notEqual(bad.exitCode,0);assert.match(bad.diagnostic,/SyntaxError/);assert.doesNotMatch(bad.diagnostic,/bot-check-/);
        await fs.writeFile(file,'throw Error("must not execute");');
        assert.equal((await runCheck(ctx,"ping",{root})).status,"passed");
        assert.equal(await fs.readFile(file,"utf8"),'throw Error("must not execute");');
    }finally{await fs.rm(root,{recursive:true,force:true});}
});
test("unauthorized contexts and arbitrary terminal commands rejected",async()=>{
    await assert.rejects(runCheck({...ctx,isOwner:false},"ping"),{code:"forbidden"});
    await assert.rejects(runCheck({...ctx,isGroup:true},"ping"),{code:"forbidden"});
    for(const target of ["../../.env","ping; ls","node -e","__proto__"])await assert.rejects(runCheck(ctx,target),{code:"unknown_target"});
});
test("bounded concurrency rejects excess work",async()=>{
    const a=runCheck(ctx,"ping"),b=runCheck(ctx,"menu");
    await assert.rejects(runCheck(ctx,"fig"),{code:"busy"});
    await Promise.all([a,b]);
    assert.equal((await runCheck(ctx,"fig")).status,"passed");
});
test("natural request dispatches only fixed check command with validated target",async()=>{
    const calls=[];
    const registry=createRegistry({loader:new Map([["devcheck",{category:"owner",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
    const text="Bot Alpha, verifica a sintaxe do ping aí";
    assert.deepEqual(directCall(text,"Bot Alpha"),{name:"check_code_syntax",arguments:{target:"ping"}});
    assert.equal(directCall("verifica a sintaxe do ping; ls","Bot Alpha"),null);
    await assert.rejects(registry.execute(ctx,{name:"check_code_syntax",arguments:{target:"ping",shell:"ls"}}),{code:"invalid_arguments"});
    const agent=createAgent({registry,botName:()=>"Bot Alpha",plan:async()=>{throw Error("unexpected planner");}});
    const result=await agent({ctx:{...ctx,text},messages:[],provider:"gemini",fallback:async()=>{throw Error("unexpected fallback");}});
    assert.equal(result.toolDelivered,true);assert.equal(calls.length,1);assert.equal(calls[0].command,"devcheck");assert.deepEqual(calls[0].args,["ping"]);
    assert.ok(getRegistry().list(ctx).some(t=>t.name==="check_code_syntax"));
});
