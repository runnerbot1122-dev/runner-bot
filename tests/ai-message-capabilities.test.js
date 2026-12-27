"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {probeCapabilities,createCapabilityReader,formatCapabilities}=require("../src/utils/aiMessageCapabilities");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const baileys=require("@whiskeysockets/baileys");
const sender="12345678901@s.whatsapp.net";
let seq=0;
const ctx=(text="",patch={})=>({chat:sender,sender,isOwner:true,isGroup:false,sessionId:"capability-test",prefix:"7",sock:{user:{id:"999@s.whatsapp.net"}},message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...patch});
test("real installed Baileys generator and codec verify a basic poll locally",async()=>{
    const report=await probeCapabilities({baileys});
    assert.equal(report.basicPoll,"encoded");
    assert.equal(report.delivery,"not_tested");
    for(const [key,value] of Object.entries(report))if(key!=="delivery")assert.ok(["encoded","not_verified"].includes(value));
    // Preserve capability evidence in CI logs without claiming real delivery.
    console.log("Baileys local capability report:",JSON.stringify(report));
});
test("silent stripping of advanced poll fields does not count as support",async()=>{
    const generator=async({poll},options)=>baileys.generateWAMessageContent({poll:{name:poll.name,values:poll.values,selectableCount:poll.selectableCount}},options);
    const r=await probeCapabilities({baileys:{proto:baileys.proto,generateWAMessageContent:generator}});
    assert.equal(r.basicPoll,"encoded");
    assert.equal(r.pollExpiry,"not_verified");
    assert.equal(r.pollVoterPrivacy,"not_verified");
    assert.equal(r.pollAddOption,"not_verified");
});
test("missing codec or generator yields unknown capabilities, not claimed delivery",async()=>{
    const r=await probeCapabilities({baileys:{}});
    assert.equal(r.basicPoll,"not_verified");
    assert.equal(r.nativeTable,"not_verified");
    assert.equal(r.quickReplySchema,"not_verified");
    assert.equal(r.listSchema,"not_verified");
    assert.equal(r.delivery,"not_tested");
    assert.match(formatCapabilities(r),/não comprova aceitação/);
});
test("capability query rejects unauthorized owners and concurrent checks",async()=>{
    let release;
    const waiting=new Promise(r=>{release=r;});
    const read=createCapabilityReader({probe:()=>waiting});
    await assert.rejects(read(ctx("",{isOwner:false})),/forbidden/);
    await assert.rejects(read(ctx("",{isGroup:true,chat:"1-2@g.us"})),/forbidden/);
    const first=read(ctx());
    await assert.rejects(read(ctx()),/busy/);
    release({basicPoll:"encoded",delivery:"not_tested"});
    assert.equal((await first).basicPoll,"encoded");
});
test("private console exposes capability report without sending a WhatsApp message",async()=>{
    const r=createConsoleRouter({enabled:true});
    const sock={sendMessage:async()=>{throw Error("must not send");},relayMessage:async()=>{throw Error("must not relay");}};
    try{
        await r.handle(ctx("7console shell on",{sock}));
        const response=await r.handle(ctx("\\ wa capabilities",{sock}));
        assert.match(response.text,/Capacidades locais de mensagens/);
        assert.match(response.text,/Enquete simples: codificação verificada/);
        assert.match(response.text,/Nenhuma mensagem de teste enviada/);
    }finally{await r.handle(ctx("7console close",{sock}));}
});

test("bound candidate capability query never falls back to the official probe",async()=>{
 const socket={};let reads=0;
 const registry={has:s=>s===socket,capabilitiesFor:async()=>{reads++;throw Error("gitplog_capabilities_unavailable");}};
 const read=createCapabilityReader({getRegistry:()=>registry,probe:async()=>{throw Error("unexpected official fallback");}});
 await assert.rejects(read(ctx("",{sock:socket})),/gitplog_capabilities_unavailable/);
 assert.equal(reads,1);
});
