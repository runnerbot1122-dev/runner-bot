"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const baileys=require("@whiskeysockets/baileys");
const {readConfig,createCanary,configureConnection,getCanary}=require("../src/utils/aiPollCanary");
const {installCandidateCodec}=require("../src/utils/aiPollCodecCandidate");
const {inspectOfflineExtensions}=require("../src/utils/aiPollWireAdapter");
const account="11111111111",recipient="22222222222",chat=recipient+"@s.whatsapp.net",sessionId="main";
const start=Date.parse("2026-12-07T21:00:00.000Z");
const env={BOT_DEV_POLL_ACCEPTANCE:"true",BOT_DEV_POLL_TEST_SESSION:sessionId,BOT_DEV_POLL_SINGLE_SESSION_ACK:"true",BOT_DEV_POLL_TEST_SENDER:account,BOT_DEV_POLL_TEST_RECIPIENT:recipient};
const config=readConfig(env,sessionId);
function setup({timeoutMs=15000,relay,direct=false,groupDelivery=false}={}){
    let clock=start,on=true,seq=0;
    const sends=[];
    const c=createCanary({baileys,config,now:()=>clock,enabled:()=>on,timeoutMs,direct,groupDelivery});
    const socket={user:{id:account+":1@s.whatsapp.net"},async relayMessage(jid,message,opts){
        const bytes=Buffer.from(baileys.proto.Message.encode(message).finish());
        const saved=await c.getMessage({id:opts.messageId,remoteJid:jid,fromMe:true});
        assert.deepEqual(Buffer.from(baileys.proto.Message.encode(saved).finish()),bytes);
        sends.push({jid,bytes,opts});
        return relay?relay(opts):opts.messageId;
    }};
    const binding=c.bind(socket);binding.open();
    const ctx=(text,extra={})=>({text,chat,sender:chat,sessionId,prefix:"7",sock:socket,isGroup:false,isOwner:true,message:{key:{remoteJid:chat,fromMe:false,id:"TEST-"+(++seq)}},...extra});
    const handle=(text,extra)=>c.handle(ctx(text,extra));
    return {c,socket,binding,sends,ctx,handle,advance:ms=>{clock+=ms;},disable:()=>{on=false;}};
}
const confirmation=preview=>/confirmar polltest ([a-f0-9]{32})/.exec(preview)[0];
test("configuration is opt-in and restricted to one configured session and distinct numbers",()=>{
    assert.equal(readConfig({},sessionId),null);
    assert.equal(readConfig(env,"other"),null);
    assert.throws(()=>readConfig({...env,BOT_DEV_POLL_SINGLE_SESSION_ACK:"false"},sessionId),/invalid_canary_config/);
    assert.throws(()=>readConfig({...env,BOT_DEV_POLL_TEST_RECIPIENT:account},sessionId),/invalid_test_accounts/);
    assert.equal(config.chat,chat);
});
test("owner-only exact commands, three independent synthetic polls, no submission before confirmation, no replay",async()=>{
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        const f=setup();
        for(const extra of [{isOwner:false},{isGroup:true},{sender:"33333333333@s.whatsapp.net"},{sessionId:"other"},{sock:{}},{message:{key:{remoteJid:chat,fromMe:true,id:"x"}}}]){
            assert.equal(await f.handle("7polltest a",extra),null);
        }
        assert.equal(await f.handle("7polltest a extra"),null);
        const a=confirmation(await f.handle("7polltest a"));
        assert.equal(f.sends.length,0);
        assert.match(await f.handle(a),/Envio submetido/);
        assert.deepEqual(inspectOfflineExtensions(f.sends[0].bytes,64),{endTime:String(start+300000)});
        assert.match(await f.handle(a),/inválida/);
        assert.match(await f.handle("7polltest a"),/já foi tentado/);
        const b=confirmation(await f.handle("7polltest b"));
        assert.match(await f.handle(b),/Envio submetido/);
        assert.deepEqual(inspectOfflineExtensions(f.sends[1].bytes,64),{hideParticipantName:true});
        const c=confirmation(await f.handle("7polltest c"));
        assert.match(await f.handle(c),/Envio submetido/);
        assert.deepEqual(inspectOfflineExtensions(f.sends[2].bytes,64),{allowAddOption:true});
        assert.match(await f.handle("7polltest status"),/3\/3/);
        assert.match(await f.handle("7polltest c"),/já foi tentado/);
        assert.equal(f.sends.length,3);
        for(const s of f.sends)assert.deepEqual(s.opts.additionalNodes,[{tag:"meta",attrs:{polltype:"creation"}}]);
        assert.ok(f.sends.every(s=>s.jid===chat));
    }finally{restore();}
});
test("same message, expired confirmation, off and reconnect reject pending submissions",async()=>{
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        const f=setup();
        const origin=f.ctx("7polltest a"),a=confirmation(await f.c.handle(origin));
        assert.match(await f.c.handle({...origin,text:a}),/inválida/);
        f.advance(60000);
        assert.match(await f.handle(a),/expirada/);
        const b=confirmation(await f.handle("7polltest b"));
        f.binding.close();
        assert.equal(await f.handle(b),null);
        const newer=f.c.bind(f.socket);newer.open();
        assert.match(await f.handle(b),/inválida/);
        const again=confirmation(await f.handle("7polltest b"));
        assert.match(await f.handle("7polltest off"),/desativado/);
        assert.match(await f.handle(again),/indisponível/);
        assert.equal(f.sends.length,0);
    }finally{restore();}
});
test("uncertain timeout blocks further trials and never retries",async()=>{
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        const f=setup({timeoutMs:50,relay:()=>new Promise(()=>{})});
        const a=confirmation(await f.handle("7polltest a"));
        assert.match(await f.handle(a),/não confirmado/);
        assert.match(await f.handle("7polltest b"),/indisponível/);
        assert.equal(f.sends.length,1);
    }finally{restore();}
});
test("startup guard rejects unregistered or different sender; inactive config does not patch codec",()=>{
    const original=baileys.proto.Message.PollCreationMessage.encode;
    assert.equal(configureConnection({env:{},id:sessionId,state:{},baileys}),null);
    for(const creds of [{registered:false,me:{id:account+"@s.whatsapp.net"}},{registered:true,me:{id:"33333333333@s.whatsapp.net"}}]){
        assert.throws(()=>configureConnection({env,id:sessionId,state:{creds},baileys}),/requires_existing_test_sender/);
    }
    assert.equal(baileys.proto.Message.PollCreationMessage.encode,original);
});

test("direct synthetic canaries submit only from the exact authorized private context and never repeat a case",async()=>{
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        const f=setup({direct:true});
        assert.equal(await f.handle("7polltest a",{isOwner:false}),null);
        assert.equal(await f.handle("7polltest a",{sessionId:"other"}),null);
        for(const which of ["a","b","c"]){
            const result=await f.handle("7polltest "+which);
            assert.match(result,/Envio submetido/);
            assert.doesNotMatch(result,/Confirme em/);
            assert.match(await f.handle("7polltest "+which),/já foi tentado/);
        }
        assert.equal(f.sends.length,3);
        assert.deepEqual(f.sends.map(s=>inspectOfflineExtensions(s.bytes,64)),[{endTime:String(start+300000)},{hideParticipantName:true},{allowAddOption:true}]);
        assert.match(await f.handle("7polltest off"),/desativado/);
        assert.match(await f.handle("7polltest a"),/indisponível/);
        assert.equal(f.sends.length,3);
    }finally{restore();}
});

test("advanced console delivery preserves all three extensions and uses native metadata",async()=>{
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        const f=setup({direct:true});
        const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
        f.socket.sendMessage=async()=>{throw Error("advanced_poll_must_use_verified_relay");};
        const router=createConsoleRouter({enabled:true,enableBridge:true,directPrivateRuntime:true,directPrivateDelivery:true,now:()=>start,runDraft:async()=>{throw Error("socket_syntax_must_not_execute");},verifyPoll:(p,{ctx})=>f.c.verifyConsolePoll(ctx,p),preparePollDelivery:(ctx,p)=>f.c.prepareConsoleDelivery(ctx,p)});
        await router.handle(f.ctx("7console js on"));await router.handle(f.ctx("7console wa on"));
        const command=f.ctx("$const pollMsg = await sock.sendMessage(m.chat,{poll:{name:'Combined test',values:['A','B'],selectableCount:1,endDate:new Date(Date.now()+300000),hideVoter:true,canAddOption:true}})");
        assert.match((await router.handle(command)).text,/Envio submetido/);
        assert.equal(f.sends.length,1);
        assert.deepEqual(inspectOfflineExtensions(f.sends[0].bytes,64),{endTime:String(start+300000),hideParticipantName:true,allowAddOption:true});
        assert.deepEqual(f.sends[0].opts.additionalNodes,[{tag:"meta",attrs:{polltype:"creation"}}]);
        assert.deepEqual(await router.handle(command),{handled:true});
        assert.equal(f.sends.length,1);
    }finally{restore();}
});
test("advanced console preparation is one-use and revocable on reconnect or off",async()=>{
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        const f=setup(),args={name:"Test",values:["A","B"],selectableCount:1,hideVoter:true};
        assert.deepEqual(await f.c.verifyConsolePoll(f.ctx("test",{isOwner:false}),args),{supported:false});
        await assert.rejects(f.c.prepareConsoleDelivery(f.ctx("test",{sessionId:"other"}),args),/forbidden/);
        const p=await f.c.prepareConsoleDelivery(f.ctx("test"),args);
        assert.equal(f.sends.length,0);
        assert.ok((await p()).key.id);
        await assert.rejects(p(),/delivery_expired/);
        const q=await f.c.prepareConsoleDelivery(f.ctx("test"),args);
        f.binding.close();f.c.bind(f.socket).open();
        await assert.rejects(q(),/delivery_expired/);
        const r=await f.c.prepareConsoleDelivery(f.ctx("test"),args);
        await f.handle("7polltest off");
        await assert.rejects(r(),/delivery_expired/);
        assert.deepEqual(await f.c.verifyConsolePoll(f.ctx("test"),args),{supported:false});
        assert.equal(f.sends.length,1);
    }finally{restore();}
});

test("advanced group polls are opt-in and confined to the exact originating group",async()=>{
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        const group="12345-67890@g.us",other="98765-43210@g.us";
        const make=(f,jid=group,extra={})=>f.ctx("test",{chat:jid,isGroup:true,message:{key:{id:"group-test",remoteJid:jid,participant:chat,fromMe:false}},...extra});
        const p={name:"Group test",values:["A","B"],selectableCount:1,hideVoter:true,canAddOption:true,endDate:new Date(start+300000).toISOString()};
        const off=setup();
        assert.deepEqual(await off.c.verifyConsolePoll(make(off),p),{supported:false});
        const f=setup({groupDelivery:true});
        assert.deepEqual(await f.c.verifyConsolePoll(make(f,group,{isOwner:false}),p),{supported:false});
        assert.deepEqual(await f.c.verifyConsolePoll(make(f,group,{sender:"333@s.whatsapp.net"}),p),{supported:false});
        assert.deepEqual(await f.c.verifyConsolePoll(make(f),p),{supported:true});
        const submit=await f.c.prepareConsoleDelivery(make(f),p);
        const result=await submit();
        assert.equal(result.key.remoteJid,group);
        assert.equal(f.sends.length,1);
        assert.deepEqual(inspectOfflineExtensions(f.sends[0].bytes,64),{endTime:String(start+300000),hideParticipantName:true,allowAddOption:true});
        assert.equal(await f.c.getMessage({...result.key,remoteJid:other}),undefined);
        assert.equal(await f.c.getMessage({...result.key,remoteJid:chat}),undefined);
        await assert.rejects(submit(),/delivery_expired/);
    }finally{restore();}
});
