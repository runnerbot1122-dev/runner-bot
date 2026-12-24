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

test("group WhatsApp bridge works independently of code worker and sends only after confirmation",async()=>{
    const calls=[];
    const sock={sendMessage:async(...args)=>{calls.push(args);return {key:{id:"sent",remoteJid:chat}};}};
    const r=createConsoleRouter({enabled:true,enableBridge:true});
    assert.match((await r.handle(ctx("7console wa on"))).text,/WhatsApp: on/);
    const p=await r.handle(ctx("\\ wa poll Qual versão? | Stable | Beta",{sock}));
    assert.match(p.text,/Qual versão\?/);assert.match(p.text,/Stable/);
    const id=/confirmar envio ([a-f0-9]{32})/.exec(p.text)[1];
    assert.equal(calls.length,0);
    assert.deepEqual(await r.handle(ctx("confirmar envio "+id,{isOwner:false,sock})),{handled:false});
    assert.deepEqual(await r.handle(ctx("confirmar envio "+id,{sessionId:"other",sock})),{handled:false});
    const c=ctx("confirmar envio "+id,{sock});
    assert.match((await r.handle(c)).text,/Envio submetido/);
    assert.deepEqual(calls,[[chat,{poll:{name:"Qual versão?",values:["Stable","Beta"],selectableCount:1}}]]);
    assert.deepEqual(await r.handle(c),{handled:true});
    await r.handle(ctx("7console close"));
    assert.deepEqual(await r.handle(c),{handled:true});
    assert.equal(calls.length,1);
});
test("bridge cancellation, disable and expiry revoke pending sends",async()=>{
    let t=0,calls=0;
    const r=createConsoleRouter({enabled:true,enableBridge:true,now:()=>t});
    const sock={sendMessage:async()=>{calls++;return {key:{id:"sent",remoteJid:chat}};}};
    const propose=async()=>/confirmar envio ([a-f0-9]{32})/.exec((await r.handle(ctx("\\ wa text Olá, grupo!",{sock}))).text)[1];
    await r.handle(ctx("7console wa on"));
    let id=await propose();
    assert.match((await r.handle(ctx("cancelar envio "+id,{sock}))).text,/cancelado/);
    assert.match((await r.handle(ctx("confirmar envio "+id,{sock}))).text,/inexistente ou expirado/);
    id=await propose();
    await r.handle(ctx("7console wa off"));
    await r.handle(ctx("7console wa on"));
    assert.match((await r.handle(ctx("confirmar envio "+id,{sock}))).text,/inexistente ou expirado/);
    id=await propose();
    t=60001;
    assert.match((await r.handle(ctx("confirmar envio "+id,{sock}))).text,/inexistente ou expirado/);
    id=await propose();
    await r.handle(ctx("7console close"));
    await r.handle(ctx("7console wa on"));
    assert.match((await r.handle(ctx("confirmar envio "+id,{sock}))).text,/inexistente ou expirado/);
    assert.equal(calls,0);
    await r.handle(ctx("7console close"));
});
test("WhatsApp bridge opt-in and validates input before any dispatch",async()=>{
    const disabled=createConsoleRouter({enabled:true});
    assert.match((await disabled.handle(ctx("7console wa on"))).text,/indisponível/);
    const r=createConsoleRouter({enabled:true,enableBridge:true});
    await r.handle(ctx("7console wa on"));
    assert.match((await r.handle(ctx("\\ wa poll Pergunta | Uma"))).text,/Não foi possível/);
    assert.match((await r.handle(ctx("\\ wa raw {}"))).text,/Uso:/);
    let calls=0;
    const sock={sendMessage:async(...args)=>{calls++;assert.deepEqual(args,[chat,{text:"Olá, grupo!"}]);throw Error("uncertain");}};
    const p=await r.handle(ctx("\\ wa text Olá, grupo!",{sock}));
    const id=/confirmar envio ([a-f0-9]{32})/.exec(p.text)[1];
    assert.match((await r.handle(ctx("confirmar envio "+id,{sock}))).text,/Não foi possível confirmar/);
    assert.match((await r.handle(ctx("confirmar envio "+id,{sock}))).text,/inexistente ou expirado/);
    assert.equal(calls,1);
    await r.handle(ctx("7console close"));
});

test("live router consumes inactive explicit console requests without sending them to conversational AI",async()=>{
    const r=createConsoleRouter({enabled:true,consumeInactive:true});
    for(const text of ["$ console.log(5)","~ print(5)","\\ ls","confirmar "+"a".repeat(32)]){
        assert.match((await r.handle(ctx(text))).text,/Console desativada/);
    }
    assert.deepEqual(await r.handle(ctx("olá")),{handled:false});
    assert.deepEqual(await r.handle(ctx("$ 5",{isOwner:false})),{handled:false});
});
test("a stalled group send does not freeze other console operations",{timeout:5000},async()=>{
    let release,calls=0;
    const gate=new Promise(resolve=>{release=resolve;});
    const sock={sendMessage:async()=>{calls++;await gate;return {key:{id:"sent",remoteJid:chat}};}};
    const r=createConsoleRouter({enabled:true,enableBridge:true,sendTimeoutMs:50});
    try{
        await r.handle(ctx("7console wa on"));
        const p=await r.handle(ctx("\\ wa text Teste",{sock}));
        const id=/confirmar envio ([a-f0-9]{32})/.exec(p.text)[1];
        assert.match((await r.handle(ctx("confirmar envio "+id,{sock}))).text,/Não foi possível confirmar/);
        assert.match((await r.handle(ctx("7console status"))).text,/WhatsApp: on/);
        assert.match((await r.handle(ctx("confirmar envio "+id,{sock}))).text,/inexistente ou expirado/);
        assert.equal(calls,1);
    }finally{release();await r.handle(ctx("7console close"));}
});

test("scheduled cleanup can reclaim idle sessions without a new message",async()=>{
    let t=0;
    const r=createConsoleRouter({enabled:true,now:()=>t});
    await r.handle(ctx("7console shell on"));
    await r.handle(ctx("\\ new src/commands/member/example.js\nmodule.exports=1;"));
    t=600001;
    assert.equal(await r.sweepExpired(),true);
    assert.match((await r.handle(ctx("7console status"))).text,/Terminal: off/);
    await r.handle(ctx("7console shell on"));
    try{assert.match((await r.handle(ctx("\\ ls"))).text,/workspace vazio/);}
    finally{await r.handle(ctx("7console close"));}
});
