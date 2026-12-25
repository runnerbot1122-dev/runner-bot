"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPublicPollRegistry}=require("../src/utils/gitplogPublicPoll");
function setup(supported=true){
 const factory=()=>{},sdk={default:factory};
 const calls=[],verified=[];
 const socket={async sendMessage(...a){calls.push(a);return {key:{id:"synthetic",remoteJid:a[0]}};}};
 const now=()=>Date.parse("2026-01-01T00:00:00Z");
 const registry=createPublicPollRegistry({verifyFactory:f=>f===factory,verify:async(p,o)=>{assert.equal(o.baileys,sdk);verified.push(p);return {supported};}});
 const opts={socket,sdk,factory,provider:"gitplog",sessionId:"gitplog-candidate"};
 const chat="123@s.whatsapp.net";
 const ctx={sock:socket,chat,sender:chat,sessionId:opts.sessionId,isOwner:true,isGroup:false,message:{key:{id:"command",fromMe:false,remoteJid:chat}}};
 const poll={name:"Teste",values:["Alfa","Beta"],selectableCount:1,hideVoter:false,canAddOption:true,endDate:"2026-01-01T01:00:00.000Z"};
 return {registry,opts,ctx,poll,calls,verified,now};
}
test("requires explicit Gitplog binding and connection, with no official SDK fallback",async()=>{
 const {registry,opts,ctx,poll,now}=setup();
 assert.equal(registry.bind({...opts,provider:"baileys"}),null);
 assert.equal(registry.bind({...opts,sessionId:"main"}),null);
 assert.equal(registry.has(ctx.sock),false);
 assert.deepEqual(await registry.verifyFor(ctx,poll,{now}),{supported:false});
 const b=registry.bind(opts);
 assert.equal(registry.has(ctx.sock),true);
 assert.deepEqual(await registry.verifyFor(ctx,poll,{now}),{supported:false});
 b.open();
 assert.equal((await registry.verifyFor(ctx,poll,{now})).supported,true);
});
test("public SDK verification preserves every explicit extension and never sends during preparation",async()=>{
 const {registry,opts,ctx,poll,now,calls,verified}=setup();
 registry.bind(opts).open();
 const send=await registry.prepare(ctx,poll,{now});
 assert.equal(calls.length,0);
 assert.deepEqual(verified[0],poll);
 await send();
 assert.deepEqual(calls,[[ctx.chat,{poll:{...poll,endDate:new Date(poll.endDate)}}]]);
 await assert.rejects(send(),/unavailable/);
});
test("unsupported extensions do not get removed or submitted",async()=>{
 const {registry,opts,ctx,poll,now,calls}=setup(false);
 registry.bind(opts).open();
 assert.equal((await registry.verifyFor(ctx,poll,{now})).supported,false);
 await assert.rejects(registry.prepare(ctx,poll,{now}),/fields_unverified/);
 assert.equal(calls.length,0);
});
test("rejects unauthorized and disconnected contexts and never reroutes prepared poll",async()=>{
 const {registry,opts,ctx,poll,now,calls}=setup();
 const b=registry.bind(opts);b.open();
 assert.equal((await registry.verifyFor({...ctx,isOwner:false},poll,{now})).supported,false);
 assert.equal((await registry.verifyFor({...ctx,sessionId:"main"},poll,{now})).supported,false);
 const send=await registry.prepare(ctx,poll,{now});
 b.close();
 await assert.rejects(send(),/unavailable/);
 assert.equal(calls.length,0);
});
test("rechecks expiry and chat after preparation",async()=>{
 const {registry,opts,ctx,poll,now,calls}=setup();
 registry.bind(opts).open();
 let clock=now();
 const send=await registry.prepare(ctx,poll,{now:()=>clock});
 clock=Date.parse(poll.endDate);
 await assert.rejects(send(),/invalid_poll_expiry/);
 assert.equal(calls.length,0);
});
