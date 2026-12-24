"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {inspect,formatReport,allowed}=require("../src/utils/aiDeveloperInspector");
const {createRegistry,getRegistry}=require("../src/utils/aiCommandRegistry");
const {directCall,buildGeminiTools,createAgent}=require("../src/utils/aiFunctionCalling");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",sock:{},message:{key:{id:"1",remoteJid:chat,fromMe:false}}};
test("real reviewed source is read without executing and yields actual imports and syntax",async()=>{
    const report=await inspect(ctx,"ping");
    assert.equal(report.path,"src/commands/member/ping.js");
    assert.equal(report.syntax,"válida");assert.match(report.sha256,/^[a-f0-9]{64}$/);
    assert.ok(report.imports.includes("../../utils/fonteNYX"));
    assert.match(formatReport(report),/Código \(até 45 linhas\)/);
    assert.match(report.source,/PONG/);
    for(const target of ["menu","menuia","fig"])assert.equal((await inspect(ctx,target)).syntax,"válida");
});
test("authorization and strict target validation happen before filesystem access",async()=>{
    for(const c of [{...ctx,isOwner:false},{...ctx,isGroup:true},{...ctx,message:{key:{remoteJid:"other",fromMe:false}}},{...ctx,message:{key:{remoteJid:chat,fromMe:true}}}]){
        assert.equal(allowed(c),false);await assert.rejects(inspect(c,"ping"),{code:"forbidden"});
    }
    for(const target of ["../../.env","__proto__","constructor","src/config/config.js",null])await assert.rejects(inspect(ctx,target),{code:"unknown_target"});
});
test("symlinks, oversized files and credential markers are blocked; syntax errors are reported without execution",async()=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),"dev-inspect-"));
    try{
        const dir=path.join(root,"src/commands/member");await fs.mkdir(dir,{recursive:true});
        const file=path.join(dir,"ping.js");
        const outside=path.join(root,"outside.js");await fs.writeFile(outside,"module.exports=1;");
        await fs.symlink(outside,file);await assert.rejects(inspect(ctx,"ping",{root}),{code:"unsafe_path"});
        await fs.unlink(file);
        await fs.writeFile(file,"x".repeat(25*1024));await assert.rejects(inspect(ctx,"ping",{root}),{code:"invalid_file"});
        await fs.writeFile(file,'const apiKey="test";');await assert.rejects(inspect(ctx,"ping",{root}),{code:"sensitive_source"});
        await fs.writeFile(file,"const =");assert.equal((await inspect(ctx,"ping",{root})).syntax,"inválida");
        await fs.writeFile(file,'throw Error("must not execute");');assert.equal((await inspect(ctx,"ping",{root})).syntax,"válida");
    }finally{await fs.rm(root,{recursive:true,force:true});}
});
test("natural requests route to original command with enum schema and never arbitrary paths",async()=>{
    const calls=[];
    const registry=createRegistry({loader:new Map([["devinspect",{category:"owner",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
    const request=directCall("Bot Alpha, analisa o código do ping aí","Bot Alpha");
    assert.deepEqual(request,{name:"inspect_code",arguments:{target:"ping"}});
    assert.equal(directCall("não analise o código do ping","Bot Alpha"),null);
    assert.equal(directCall("analisa o código do ../../.env","Bot Alpha"),null);
    const tools=buildGeminiTools(registry.list(ctx));
    assert.deepEqual(tools[0].parameters.properties.target.enum,["ping","menu","menuia","fig"]);
    assert.deepEqual(registry.list({...ctx,isGroup:true}),[]);
    await assert.rejects(registry.execute(ctx,{name:"inspect_code",arguments:{target:"../config"}}),{code:"invalid_arguments"});
    const agent=createAgent({registry,botName:()=>"Bot Alpha",plan:async()=>{throw Error("unexpected planner");}});
    const result=await agent({ctx:{...ctx,text:"Bot Alpha, analisa o código do ping aí"},messages:[],provider:"gemini",fallback:async()=>{throw Error("unexpected fallback");}});
    assert.equal(result.toolDelivered,true);assert.equal(calls.length,1);assert.equal(calls[0].command,"devinspect");assert.deepEqual(calls[0].args,["ping"]);
    assert.ok(getRegistry().list(ctx).some(t=>t.name==="inspect_code"));
});
test("original command replies with real report only to authorized private owner",async()=>{
    const command=require("../src/commands/owner/devinspect");
    const replies=[];
    const c={...ctx,args:["ping"],reply:async text=>replies.push(text)};
    assert.deepEqual(await command.execute(c),{ok:true});
    assert.match(replies[0],/src\/commands\/member\/ping.js/);
    assert.deepEqual(await command.execute({...c,isOwner:false}),{ok:false});
    assert.doesNotMatch(replies[1],/PONG/);
});
