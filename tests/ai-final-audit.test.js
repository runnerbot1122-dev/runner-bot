"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRegistry,hasStickerMedia}=require("../src/utils/aiCommandRegistry");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",sock:{},message:{key:{id:"1",remoteJid:chat,fromMe:false}}};
test("registry rejects mismatched destinations before command dispatch",async()=>{
    let count=0;
    const registry=createRegistry({loader:new Map([["ping",{category:"member",execute(){}}]]),runCommand:async()=>{count++;return {status:"completed"};}});
    await assert.rejects(registry.execute({...ctx,message:{key:{...ctx.message.key,remoteJid:"456@s.whatsapp.net"}}},{name:"bot_ping",arguments:{}}),{code:"invalid_context"});
    assert.equal(count,0);
    assert.equal(hasStickerMedia(undefined),false);
    assert.equal(hasStickerMedia({}),false);
});
test("syntax command reports failure to runner rather than claiming success",async()=>{
    const sandbox=require("../src/utils/aiTerminalSandbox");
    const original=sandbox.runCheck;
    const commandPath=require.resolve("../src/commands/owner/devcheck");
    const cached=require.cache[commandPath];
    try{
        sandbox.runCheck=async()=>({target:"ping",path:"src/commands/member/ping.js",sha256:"a".repeat(64),status:"failed",exitCode:1,diagnostic:"SyntaxError"});
        delete require.cache[commandPath];
        const command=require(commandPath),replies=[];
        const result=await command.execute({...ctx,args:["ping"],reply:async s=>replies.push(s)});
        assert.equal(result.ok,false);
        assert.match(replies[0],/FALHOU/);
    }finally{sandbox.runCheck=original;delete require.cache[commandPath];if(cached)require.cache[commandPath]=cached;}
});
