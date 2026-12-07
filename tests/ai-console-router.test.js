"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";
let seq=0;
function ctx(text,changes={}){
    return {chat,sender,sessionId:"test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text,...changes};
}
test("disabled and unauthorized router preserves normal message processing",async()=>{
    assert.deepEqual(await createConsoleRouter().handle(ctx("7console shell on")),{handled:false});
    const r=createConsoleRouter({enabled:true});
    assert.deepEqual(await r.handle(ctx("7console shell on",{isOwner:false,isAdmin:true})),{handled:false});
    assert.deepEqual(await r.handle(ctx("olá")),{handled:false});
    assert.match((await r.handle(ctx("7console js on"))).text,/Worker isolado indisponível/);
    assert.match((await r.handle(ctx("7console py on"))).text,/Worker isolado indisponível/);
});
test("group shell creates, checks and edits isolated drafts with hash preconditions",async()=>{
    const r=createConsoleRouter({enabled:true});
    const file="src/commands/member/example.js";
    try{
        assert.match((await r.handle(ctx("7console shell on"))).text,/Terminal: on/);
        const create=ctx("\\ new "+file+"\nmodule.exports=42;");
        const saved=await r.handle(create);
        const hash=/SHA-256: ([a-f0-9]{64})/.exec(saved.text)[1];
        assert.deepEqual(await r.handle(create),{handled:true});
        assert.match((await r.handle(ctx("\\ cat "+file))).text,/module.exports=42/);
        assert.match((await r.handle(ctx("\\ check "+file))).text,/Execução concluída/);
        assert.match((await r.handle(ctx("\\ edit "+file+" "+hash+"\nmodule.exports=43;"))).text,/Rascunho salvo/);
        assert.match((await r.handle(ctx("\\ edit "+file+" "+hash+"\nmodule.exports=99;"))).text,/Não foi possível/);
        assert.match((await r.handle(ctx("\\ cat "+file))).text,/module.exports=43/);
        assert.deepEqual(await r.handle(ctx("\\ ls",{sessionId:"other"})),{handled:false});
        const other="999@g.us";
        assert.deepEqual(await r.handle(ctx("\\ ls",{chat:other,message:{key:{id:"other",remoteJid:other,participant:sender,fromMe:false}}})),{handled:false});
        assert.match((await r.handle(ctx("7console shell off"))).text,/Terminal: off/);
        await r.handle(ctx("7console shell on"));
        assert.match((await r.handle(ctx("\\ ls"))).text,/workspace vazio/);
    }finally{await r.handle(ctx("7console close"));}
});
test("runtime proposals require fresh confirmation, cancel on disable and deduplicate dispatch",async()=>{
    const calls=[];
    const r=createConsoleRouter({enabled:true,runDraft:async d=>{calls.push(d);return {status:"passed",exitCode:0,output:"5"};}});
    try{
        await r.handle(ctx("7console js on"));
        const p=await r.handle(ctx("$ console.log(2+3)"));
        const id=/confirmar ([a-f0-9]{32})/.exec(p.text)[1];
        assert.equal(calls.length,0);
        const c=ctx("confirmar "+id);
        assert.match((await r.handle(c)).text,/Saída não verificada:\n5/);
        assert.deepEqual(await r.handle(c),{handled:true});
        assert.equal(calls.length,1);
        await r.handle(ctx("7console py on"));
        const q=await r.handle(ctx("~ print(5)"));
        const next=/confirmar ([a-f0-9]{32})/.exec(q.text)[1];
        await r.handle(ctx("7console py off"));
        assert.match((await r.handle(ctx("confirmar "+next))).text,/inexistente ou expirada/);
        assert.equal(calls.length,1);
    }finally{await r.handle(ctx("7console close"));}
});
test("expired session discards its workspace before subsequent requests",async()=>{
    let t=0;
    const r=createConsoleRouter({enabled:true,now:()=>t});
    await r.handle(ctx("7console shell on"));
    await r.handle(ctx("\\ new src/commands/member/example.js\nmodule.exports=1;"));
    t=600001;
    assert.deepEqual(await r.handle(ctx("\\ ls")),{handled:false});
    await r.handle(ctx("7console shell on"));
    try{assert.match((await r.handle(ctx("\\ ls"))).text,/workspace vazio/);}
    finally{await r.handle(ctx("7console close"));}
});
