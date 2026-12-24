"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createFileManager}=require("../src/utils/aiFileManager");
const {createShellConsole,parseShell}=require("../src/utils/aiShellConsole");
const {applyPatch}=require("../src/utils/aiPatchEngine");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,sessionId:"test",isOwner:true,isGroup:false,message:{key:{id:"a",remoteJid:chat,fromMe:false}}};
const name="src/commands/member/ping.js",original="module.exports=1;\n";
const sha256=crypto.createHash("sha256").update(original).digest("hex");
const inspectSource=async()=>({path:name,source:original,sha256});
test("status and diff reflect the original reviewed baseline across multiple edits",async()=>{
    const m=await createFileManager(ctx,{inspectSource});
    try{
        const a=await m.importReviewed("ping"),s=createShellConsole(ctx,{manager:m});
        assert.match((await s.execute({...ctx,text:"\\ git status"})).output,/Nenhuma alteração/);
        const b=await m.edit(name,a.currentHash,"module.exports=2;\n");
        await m.edit(name,b.currentHash,"module.exports=3;\n");
        const d=await m.diff(name);
        assert.equal(d.originalHash,sha256);assert.equal(applyPatch(original,d.patch),"module.exports=3;\n");
        assert.match((await s.execute({...ctx,text:"\\ git status"})).output,/M src\/commands\/member\/ping\.js/);
        const out=(await s.execute({...ctx,text:"\\ git diff "+name})).output;
        assert.match(out,/- module\.exports=1/);assert.match(out,/\+ module\.exports=3/);
        assert.doesNotMatch(out,/module\.exports=2/);
        await m.edit(name,d.currentHash,original);
        assert.match((await s.execute({...ctx,text:"\\ git status"})).output,/Nenhuma alteração/);
    }finally{await m.close();}
});
test("new draft shows additions without claiming a real Git commit",async()=>{
    const m=await createFileManager(ctx);
    try{
        const file="src/commands/member/example.js";
        await m.create(file,"module.exports=42;\n");
        const s=createShellConsole(ctx,{manager:m});
        const d=await m.diff(file);
        assert.equal(d.originalHash,null);assert.equal(d.patch.added,1);assert.equal(d.patch.removed,0);
        const status=await s.execute({...ctx,text:"\\ git status"});
        assert.match(status.output,/A src\/commands\/member\/example\.js/);
        assert.match(status.output,/não Git real/);
    }finally{await m.close();}
});
test("terminal rejects unsupported Git commands and path traversal",()=>{
    for(const cmd of ["\\ git push","\\ git commit","\\ git diff ../x.js","\\ git status --porcelain","\\ git diff "+name+"; ls","\\ git diff","\\ git status\n"])assert.throws(()=>parseShell(cmd),/invalid_shell_request/);
});
