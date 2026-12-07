"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {authorizeConsole}=require("../src/utils/aiConsoleAuthorization");
const {createConsole,parseConsole}=require("../src/utils/aiDeveloperConsole");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const {runConsoleDraft}=require("../scripts/ai-console-runner");
const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";
let seq=0;
const ctx=(text="",changes={})=>({chat,sender,sessionId:"integration-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text,...changes});
test("console authorization uses only the originating participant, not remote or participant alternates",async()=>{
    const forged=ctx("7console shell on");
    forged.message.key.participant="99999999999@s.whatsapp.net";
    forged.message.key.participantAlt=sender;
    forged.message.key.remoteJidAlt=sender;
    let calls=0;
    const resolve=async(sock,group,jid,alts)=>{
        calls++;assert.equal(group,chat);assert.equal(jid,forged.message.key.participant);assert.deepEqual(alts,[]);
        return {owner:false,admin:true,level:"admin"};
    };
    assert.equal(await authorizeConsole(forged,resolve),null);
    assert.equal(calls,1);
    const real=ctx();
    const authorized=await authorizeConsole(real,async()=>({owner:true,admin:true,level:"owner"}));
    assert.equal(authorized.sender,sender);
    assert.equal(authorized.isOwner,true);
    const lid=ctx();lid.message.key.participant="987654321@lid";
    const mapped=await authorizeConsole(lid,async(sock,group,jid,alts)=>{
        assert.equal(jid,"987654321@lid");assert.deepEqual(alts,[]);
        return {owner:true,admin:true,level:"owner"};
    });
    assert.equal(mapped.sender,"987654321@lid");
    assert.equal(await authorizeConsole(real,async()=>{throw Error("offline");}),null);
    const pv=ctx("",{chat:sender,isGroup:false,message:{key:{id:"private",remoteJid:sender,fromMe:false}}});
    assert.equal((await authorizeConsole(pv,async(sock,jid,origin,alts)=>{assert.equal(origin,sender);assert.deepEqual(alts,[]);return {owner:true};})).sender,sender);
});
test("compact JS requires explicit active session and a new confirmation",async()=>{
    assert.equal(parseConsole("$5"),null);
    assert.equal(parseConsole("$const x=await Promise.resolve(5); return x;").language,"javascript_async");
    assert.equal(parseConsole("$ console.log(5)").language,"javascript");
    const calls=[];
    const router=createConsoleRouter({enabled:true,consumeInactive:true,runDraft:async d=>{calls.push(d);return {status:"passed",exitCode:0,output:"5"};}});
    try{
        assert.deepEqual(await router.handle(ctx("$await Promise.resolve(5)")),{handled:false});
        await router.handle(ctx("7console js on"));
        const p=await router.handle(ctx("$const x=await Promise.resolve(5);return x;"));
        const id=/confirmar ([a-f0-9]{32})/.exec(p.text)[1];
        assert.equal(calls.length,0);
        assert.match((await router.handle(ctx("confirmar "+id))).text,/Execução concluída/);
        assert.equal(calls[0].language,"javascript_async");
        assert.equal(calls[0].source,"const x=await Promise.resolve(5);return x;");
        const q=await router.handle(ctx("$await Promise.resolve(6)"));
        const next=/confirmar ([a-f0-9]{32})/.exec(q.text)[1];
        await router.handle(ctx("7console js off"));
        await router.handle(ctx("7console js on"));
        assert.match((await router.handle(ctx("confirmar "+next))).text,/inexistente ou expirada/);
        assert.equal(calls.length,1);
    }finally{await router.handle(ctx("7console close"));}
});
test("console help and status expose the actual developer agent lifecycle",async()=>{
    const router=createConsoleRouter({enabled:true,generateCode:async()=>{throw Error("must_not_generate");}});
    try{
        assert.match((await router.handle(ctx("7console status"))).text,/Developer Agent: disponível/);
        const help=await router.handle(ctx("7console help"));
        assert.match(help.text,/ai build/);assert.match(help.text,/ai fix-test/);
        assert.match((await router.handle(ctx("7console shell on"))).text,/Developer Agent: ativo/);
        assert.match((await router.handle(ctx("7console shell off"))).text,/Developer Agent: disponível/);
    }finally{await router.handle(ctx("7console close"));}
});
test("real isolated async runtime supports await and return without bot context",{skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1",timeout:45000},async()=>{
    const c=createConsole();
    const p=c.propose(ctx("$const x=await Promise.resolve(42);return x;"));
    const d=c.confirm(ctx("confirmar "+p.id),p.id);
    const r=await runConsoleDraft(d);
    assert.equal(r.status,"passed",r.output);
    assert.match(r.output,/# 42/);
});
