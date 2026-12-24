"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {parseShell,createShellConsole}=require("../src/utils/aiShellConsole");
const {createFileManager}=require("../src/utils/aiFileManager");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,sessionId:"test",isOwner:true,isGroup:false,message:{key:{id:"a",remoteJid:chat,fromMe:false}}};
const name="src/commands/member/example.js";
test("accepts only exact virtual workspace operations",()=>{
    assert.deepEqual(parseShell("\\ ls"),{command:"ls",file:undefined});
    assert.deepEqual(parseShell("\\ cat "+name),{command:"cat",file:name});
    for(const input of ["\\ ls; pwd","\\ ls | cat","\\ cat ../package.json","\\ cat /etc/passwd","\\ cat .env","\\ ls extra","\\ check","\\ npm install x","\\ cat "+name+"\n","\\ pwd $(date)"])assert.throws(()=>parseShell(input),/invalid_shell_request/);
});
test("private owner can list and read only a draft workspace",async()=>{
    const m=await createFileManager(ctx);
    try{
        const e=await m.create(name,"module.exports=42;");
        const s=createShellConsole(ctx,{manager:m});
        assert.match((await s.execute({...ctx,text:"\\ pwd"})).output,/virtual/);
        assert.match((await s.execute({...ctx,text:"\\ ls"})).output,/example\.js/);
        assert.equal((await s.execute({...ctx,text:"\\ cat "+name})).output,"module.exports=42;");
        assert.match((await s.execute({...ctx,text:"\\ sha256 "+name})).output,new RegExp(e.currentHash));
        await assert.rejects(s.execute({...ctx,text:"\\ cat src/commands/member/ping.js"}),/unknown_file/);
    }finally{await m.close();}
});
test("rechecks trusted authorization and isolates owner/session scopes",async()=>{
    const m=await createFileManager(ctx);
    try{
        assert.throws(()=>createShellConsole({...ctx,isOwner:false},{manager:m}),/forbidden/);
        const s=createShellConsole(ctx,{manager:m});
        for(const changes of [{isOwner:false},{isGroup:true},{sessionId:"other"},{sender:"456@s.whatsapp.net"}])await assert.rejects(s.execute({...ctx,...changes,text:"\\ ls"}),/forbidden/);
    }finally{await m.close();}
});
test("syntax check uses draft contents and does not execute them",async()=>{
    const m=await createFileManager(ctx);
    try{
        const e=await m.create(name,'throw Error("never executed");');
        const s=createShellConsole(ctx,{manager:m});
        assert.equal((await s.execute({...ctx,text:"\\ check "+name})).status,"passed");
        await m.edit(name,e.currentHash,"const =");
        const r=await s.execute({...ctx,text:"\\ check "+name});
        assert.equal(r.status,"failed");assert.match(r.output,/SyntaxError/);
    }finally{await m.close();}
});
test("bounds output and rejects overlapping operations",async()=>{
    const m=await createFileManager(ctx);
    try{
        await m.create(name,"x".repeat(4000));
        let release;
        const gate=new Promise(resolve=>{release=resolve;});
        const s=createShellConsole(ctx,{manager:m,check:async()=>{await gate;return {status:"passed",exitCode:0,output:""};}});
        const r=await s.execute({...ctx,text:"\\ cat "+name});
        assert.equal(r.truncated,true);assert.equal(r.output.length,3000);
        const p=s.execute({...ctx,text:"\\ check "+name});
        try{await assert.rejects(s.execute({...ctx,text:"\\ ls"}),/busy/);}finally{release();await p;}
    }finally{await m.close();}
});
