"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {validateAdvancedPoll,sendContent,verifyAdvancedPoll}=require("../src/utils/aiAdvancedPolls");
const {createBridge,validate}=require("../src/utils/aiWhatsAppBridge");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const baileys=require("@whiskeysockets/baileys");
const sender="12345678901@s.whatsapp.net",now=()=>Date.parse("2026-12-07T21:00:00.000Z");
const basic={name:"Preferência",values:["Estável","Beta"],selectableCount:2};
const full={...basic,endDate:"2026-12-08T05:00:00.000Z",hideVoter:true,canAddOption:false};
const request=arguments_=>({operation:"create_advanced_poll",arguments:arguments_});
let seq=0;
const ctx=(text="",patch={})=>({chat:sender,sender,isOwner:true,isGroup:false,sessionId:"advanced-poll-test",prefix:"7",sock:{},message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...patch});
test("strict advanced poll arguments preserve explicit false and absolute future expiry",()=>{
    assert.deepEqual(validateAdvancedPoll(full,{now}),full);
    assert.ok(sendContent(full,{now}).poll.endDate instanceof Date);
    assert.deepEqual(validate(request(full),{now}).content.poll,full);
    for(const args of [
        {...basic,values:["A","a"]},{...basic,values:Array(2)},{...basic,values:["A",{name:"B"}]},
        {...basic,selectableCount:3},{...basic,selectableCount:-1},{...basic,hideVoter:"true"},
        {...basic,canAddOption:null},{...basic,endDate:"2026-12-07T20:00:00.000Z"},
        {...basic,endDate:"2026-12-30T05:00:00.000Z"},{...basic,endDate:"2026-12-08"},
        {...basic,jid:"other@s.whatsapp.net"}
    ])assert.throws(()=>validateAdvancedPoll(args,{now}));
    assert.throws(()=>validate({operation:"create_poll",arguments:{...basic,values:Array(2),selectableCount:1}}));
});
test("actual installed generator and protobuf preserve multiple selections",async()=>{
    assert.deepEqual(await verifyAdvancedPoll(basic,{baileys,now}),{supported:true,unsupported:[]});
    const report=await verifyAdvancedPoll(full,{baileys,now});
    console.log("Advanced poll exact-wire check:",JSON.stringify(report));
    assert.equal(report.supported,report.unsupported.length===0);
});
test("a generator silently stripping advanced options is rejected before send",async()=>{
    const generator=async({poll},opts)=>baileys.generateWAMessageContent({poll:{name:poll.name,values:poll.values,selectableCount:poll.selectableCount}},opts);
    const result=await verifyAdvancedPoll(full,{baileys:{proto:baileys.proto,generateWAMessageContent:generator},now});
    assert.equal(result.supported,false);
    assert.deepEqual(result.unsupported,["expiração","privacidade dos votos","adição de opções"]);
    const bridge=createBridge({enabled:true,now,verifyPoll:async()=>result});
    const p=bridge.propose(ctx(),request(full));
    let sends=0;
    const c=ctx("confirmar envio "+p.id,{sock:{sendMessage:async()=>{sends++;}}});
    assert.equal((await bridge.confirm(c,p.id)).status,"unsupported");
    assert.equal(sends,0);
});
test("confirmed multiple-selection poll submits unchanged payload once through actual preflight",async()=>{
    const bridge=createBridge({enabled:true,now}),calls=[];
    const p=bridge.propose(ctx(),request(basic));
    p.preview.poll.values[0]="Changed";
    const c=ctx("confirmar envio "+p.id,{sock:{sendMessage:async(...args)=>{calls.push(args);return {key:{id:"sent",remoteJid:sender}};}}});
    assert.equal((await bridge.confirm(c,p.id)).status,"submitted");
    assert.deepEqual(calls,[[sender,{poll:basic}]]);
    await assert.rejects(bridge.confirm(c,p.id),/invalid_confirmation/);
});
test("deadline during verification prevents delayed delivery even if the verifier later succeeds",async()=>{
    let release,entered;
    const enteredPromise=new Promise(r=>{entered=r;});
    const waiting=new Promise(r=>{release=r;});
    let sends=0;
    const bridge=createBridge({enabled:true,now,sendTimeoutMs:50,verifyPoll:async()=>{entered();return waiting;}});
    const p=bridge.propose(ctx(),request(basic));
    const confirmation=bridge.confirm(ctx("confirmar envio "+p.id,{sock:{sendMessage:async()=>{sends++;}}}),p.id);
    await enteredPromise;
    assert.equal((await confirmation).status,"not_sent");
    release({supported:true});
    await new Promise(r=>setImmediate(r));
    assert.equal(sends,0);
});
test("console blocks unsupported settings and supports a verified multiple-selection poll",async()=>{
    let probes=0;
    const calls=[];
    const router=createConsoleRouter({enabled:true,enableBridge:true,now,verifyPoll:async(p,opts)=>{
        probes++;
        return verifyAdvancedPoll(p,{...opts,baileys});
    }});
    const sock={sendMessage:async(...args)=>{calls.push(args);return {key:{id:"sent",remoteJid:sender}};}};
    try{
        await router.handle(ctx("7console wa on",{sock}));
        const p=await router.handle(ctx("\\ wa poll-advanced "+JSON.stringify(basic),{sock}));
        assert.match(p.text,/selectableCount/);
        const id=/confirmar envio ([a-f0-9]{32})/.exec(p.text)[1];
        assert.equal(calls.length,0);
        assert.match((await router.handle(ctx("confirmar envio "+id,{sock}))).text,/Envio submetido/);
        assert.equal(probes,2);
        assert.deepEqual(calls,[[sender,{poll:basic}]]);
    }finally{await router.handle(ctx("7console close",{sock}));}
    const blocked=createConsoleRouter({enabled:true,enableBridge:true,now,verifyPoll:async()=>({supported:false,unsupported:["expiração"]})});
    try{
        await blocked.handle(ctx("7console wa on",{sock}));
        const p=await blocked.handle(ctx("\\ wa poll-advanced "+JSON.stringify(full),{sock}));
        assert.match(p.text,/Nenhuma enquete será enviada/);
        assert.doesNotMatch(p.text,/confirmar envio/);
        assert.equal(calls.length,1);
    }finally{await blocked.handle(ctx("7console close",{sock}));}
});

test("prepared poll transport cannot submit after its preflight deadline",async()=>{
    let release,entered,sends=0;
    const waiting=new Promise(r=>{release=r;});
    const enteredPromise=new Promise(r=>{entered=r;});
    const bridge=createBridge({enabled:true,now,sendTimeoutMs:50,verifyPoll:async()=>({supported:true}),
        preparePollDelivery:async()=>{entered();await waiting;return async()=>{sends++;};}});
    const p=bridge.propose(ctx(),request(full));
    const c=ctx("confirmar envio "+p.id,{sock:{sendMessage:async()=>{throw Error("legacy send forbidden");}}});
    const result=bridge.confirm(c,p.id);
    await enteredPromise;
    assert.equal((await result).status,"not_sent");
    release();
    await new Promise(r=>setImmediate(r));
    assert.equal(sends,0);
});
test("prepared poll transport rechecks scope and proposal expiry before submission",async()=>{
    for(const change of ["scope","expiry"]){
        let clock=now(),sends=0;
        const bridge=createBridge({enabled:true,now:()=>clock,verifyPoll:async()=>({supported:true}),
            preparePollDelivery:async c=>{
                if(change==="scope")c.sessionId="other";
                else clock+=60001;
                return async()=>{sends++;};
            }});
        const p=bridge.propose(ctx(),request(full));
        const c=ctx("confirmar envio "+p.id,{sock:{sendMessage:async()=>{throw Error("legacy send forbidden");}}});
        assert.equal((await bridge.confirm(c,p.id)).status,"not_sent");
        assert.equal(sends,0);
    }
});
test("prepared transport submits once and never falls back to a legacy send",async()=>{
    let attempts=0,legacy=0;
    const bridge=createBridge({enabled:true,now,verifyPoll:async()=>({supported:true}),
        preparePollDelivery:async(c,p)=>{assert.deepEqual(p,full);return async()=>{attempts++;throw Error("uncertain");};}});
    const p=bridge.propose(ctx(),request(full));
    const c=ctx("confirmar envio "+p.id,{sock:{sendMessage:async()=>{legacy++;}}});
    assert.equal((await bridge.confirm(c,p.id)).status,"unconfirmed");
    await assert.rejects(bridge.confirm(c,p.id),/invalid_confirmation/);
    assert.equal(attempts,1);
    assert.equal(legacy,0);
});
