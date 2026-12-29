"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPublicPollRegistry}=require("../src/utils/gitplogPublicPoll");
function setup(supported=true,imageDeliveryApproved=()=>false,commandDeliveryApproved=()=>false){
 const factory=()=>{},sdk={default:factory,generateWAMessageFromImagePoll:()=>{throw Error("fixture must not call real helper");}};
 const calls=[],verified=[];
 const socket={async sendMessage(...a){calls.push(a);return {key:{id:"synthetic",remoteJid:a[0]}};}};
 const now=()=>Date.parse("2026-01-01T00:00:00Z");
 const registry=createPublicPollRegistry({imageDeliveryApproved,commandDeliveryApproved,verifyFactory:f=>f===factory,verify:async(p,o)=>{assert.equal(o.baileys,sdk);verified.push(p);return {supported};}});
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

const png=()=>Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13]),Buffer.from("IHDR"),Buffer.alloc(17)]);
const withImage=p=>({...p,values:[{name:"Alfa",imageId:"red"},"Beta"]});
test("image preparation is disabled by default and never resolves assets",async()=>{
 const f=setup();f.registry.bind(f.opts).open();let resolved=0;
 await assert.rejects(f.registry.prepareImage(f.ctx,withImage(f.poll),{now:f.now,resolveAsset:async()=>{resolved++;return png();}}),/image_poll_unavailable/);
 assert.equal(resolved,0);assert.equal(f.calls.length,0);
});
test("approved synthetic image adapter preserves settings and submits exactly once via public method",async()=>{
 const f=setup(true,()=>true);f.registry.bind(f.opts).open();const bytes=png();
 const send=await f.registry.prepareImage(f.ctx,withImage(f.poll),{now:f.now,resolveAsset:async id=>{assert.equal(id,"red");return bytes;}});
 assert.equal(f.calls.length,0);assert.deepEqual(f.verified,[f.poll]);
 const original=Buffer.from(bytes);bytes[20]=7;
 await send();
 assert.deepEqual(f.calls,[[f.ctx.chat,{poll:{...f.poll,values:[{name:"Alfa",image:original},"Beta"],endDate:new Date(f.poll.endDate)}}]]);
 await assert.rejects(send(),/image_poll_unavailable/);
});
test("image preparation rejects unverified settings or changed context",async()=>{
 const f=setup(false,()=>true);f.registry.bind(f.opts).open();
 await assert.rejects(f.registry.prepareImage(f.ctx,withImage(f.poll),{now:f.now,resolveAsset:async()=>png()}),/fields_unverified/);
 assert.equal(f.calls.length,0);
 const g=setup(true,()=>true);g.registry.bind(g.opts).open();
 await assert.rejects(g.registry.prepareImage(g.ctx,withImage(g.poll),{now:g.now,resolveAsset:async()=>{g.ctx.message.key.id="changed";return png();}}),/image_poll_unavailable/);
 assert.equal(g.calls.length,0);
});
test("prepared image submission rechecks approval, message scope and expiration",async()=>{
 let allowed=true;const f=setup(true,()=>allowed);f.registry.bind(f.opts).open();
 let clock=f.now();const o={now:()=>clock,resolveAsset:async()=>png()};
 const send=await f.registry.prepareImage(f.ctx,withImage(f.poll),o);
 allowed=false;await assert.rejects(send(),/image_poll_unavailable/);
 allowed=true;clock=Date.parse(f.poll.endDate);await assert.rejects(send(),/invalid_poll_expiry/);
 assert.equal(f.calls.length,0);
});

test("candidate capability query uses bound SDK and fails closed on scope or disconnect",async()=>{
 const factory=()=>{},sdk={default:factory};let calls=0,release;
 const registry=createPublicPollRegistry({verifyFactory:f=>f===factory,capabilityProbe:async({baileys,current})=>{
  assert.equal(baileys,sdk);assert.equal(current(),true);calls++;
  if(calls===2)await new Promise(r=>{release=r;});
  return {pollExpiry:"encoded",delivery:"not_tested"};
 }});
 const socket={sendMessage(){throw Error("unexpected send");}},chat="123@s.whatsapp.net";
 const ctx={sock:socket,chat,sender:chat,isOwner:true,isGroup:false,sessionId:"gitplog-candidate",message:{key:{id:"cap",remoteJid:chat,fromMe:false}}};
 const binding=registry.bind({socket,sdk,factory,provider:"gitplog",sessionId:ctx.sessionId});
 await assert.rejects(registry.capabilitiesFor(ctx),/unavailable/);
 binding.open();
 await assert.rejects(registry.capabilitiesFor({...ctx,isOwner:false}),/unavailable/);
 assert.equal((await registry.capabilitiesFor(ctx)).pollExpiry,"encoded");
 const pending=registry.capabilitiesFor(ctx);binding.close();release();
 await assert.rejects(pending,/unavailable/);
 assert.equal(calls,2);
});
test("native report verifies both boolean values and never claims delivery",async()=>{
 const {probeGitplogCapabilities}=require("../src/utils/gitplogCapabilities");
 const sdk={};const calls=[];
 const r=await probeGitplogCapabilities({baileys:sdk,now:()=>Date.parse("2026-01-01T00:00:00Z"),probe:async()=>({nativeTable:"encoded",delivery:"anything"}),verify:async(p,o)=>{
  assert.equal(o.baileys,sdk);calls.push(p);
  return {supported:p.hideVoter!==false};
 }});
 assert.equal(calls.length,8);assert.equal(r.pollExpiry,"encoded");
 assert.equal(r.pollVoterPrivacy,"not_verified");assert.equal(r.pollAddOption,"encoded");
 assert.equal(r.pollCombined,"encoded");assert.equal(r.nativeTable,"encoded");assert.equal(r.delivery,"not_tested");
});

test("command submission gate stays closed by default even on a bound open synthetic socket",async()=>{
 const f=setup(true,()=>true);f.registry.bind(f.opts).open();
 let resolved=0;
 assert.equal(f.registry.commandAvailable(f.ctx),false);
 await assert.rejects(f.registry.prepareCommand(f.ctx,"Q | A :: https://files.catbox.moe/a.png | B",{now:f.now,resolveRemote:async()=>{resolved++;return png();}}),/command_unavailable/);
 assert.equal(resolved,0);assert.equal(f.calls.length,0);
});
test("approved synthetic command resolves external image once, preserves settings, and submits once",async()=>{
 const f=setup(true,()=>true,()=>true);f.registry.bind(f.opts).open();
 const requested=[];
 const send=await f.registry.prepareCommand(f.ctx,"Q | A :: https://files.catbox.moe/a.png | B --select 1 --end 1h --hide-voter --no-add-option",{now:f.now,resolveRemote:async url=>{requested.push(url);return png();}});
 assert.deepEqual(requested,["https://files.catbox.moe/a.png"]);
 assert.equal(f.calls.length,0);
 await send();
 const [chat,content]=f.calls[0];
 assert.equal(chat,f.ctx.chat);
 assert.deepEqual(content.poll,{name:"Q",values:[{name:"A",image:png()},"B"],selectableCount:1,endDate:new Date(f.now()+3600000),hideVoter:true,canAddOption:false});
 await assert.rejects(send(),/command_unavailable/);
 assert.equal(f.calls.length,1);
});
test("command image gate and exact message scope are rechecked before resolution and submission",async()=>{
 const f=setup(true,()=>false,()=>true);f.registry.bind(f.opts).open();
 let calls=0;
 await assert.rejects(f.registry.prepareCommand(f.ctx,"Q | A :: https://files.catbox.moe/a.png | B",{now:f.now,resolveRemote:async()=>{calls++;return png();}}),/command_unavailable/);
 assert.equal(calls,0);
 const g=setup(true,()=>true,()=>true);g.registry.bind(g.opts).open();
 const send=await g.registry.prepareCommand(g.ctx,"Q | A | B --end 1h",{now:g.now});
 g.ctx.message.key.id="other";
 await assert.rejects(send(),/command_unavailable/);
 assert.equal(g.calls.length,0);
});

test("authorized migrated live session enables text poll commands but not image or candidate submission",async()=>{
 const {liveTextPollApproved}=require("../src/utils/gitplogPublicPoll");
 const sessionId="local-session-nova",env={RUNNER_SDK:"gitplog",RUNNER_GITPLOG_LIVE:"true",RUNNER_HOST:"altare",RUNNER_ALTARE_LIVE:"true",RUNNER_ALTARE_PAIRING:"false",RUNNER_AUTH_STORE:"local",RUNNER_SETTINGS_STORE:"supabase",RUNNER_GITPLOG_LIVE_SESSION:sessionId,RUNNER_VAULT_SESSION_ID:"fixture"};
 const f=setup(true,()=>false,ctx=>liveTextPollApproved(ctx,env));
 const b=f.registry.bind({...f.opts,sessionId,env});assert.ok(b);b.open();
 const ctx={...f.ctx,sessionId};
 assert.equal(f.registry.commandAvailable(ctx),true);
 assert.equal(f.registry.commandAvailable({...ctx,isOwner:false}),false);
 assert.equal(liveTextPollApproved({...ctx,sessionId:"gitplog-candidate"},env),false);
 assert.equal(liveTextPollApproved(ctx,{...env,RUNNER_GITPLOG_LIVE:"false"}),false);
 const send=await f.registry.prepareCommand(ctx,"avancada Q | A | B --end 1h --hide-voter --no-add-option",{now:f.now});
 await send();await assert.rejects(send(),/unavailable/);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0][1].poll.hideVoter,true);assert.equal(f.calls[0][1].poll.canAddOption,false);
 let downloads=0;
 await assert.rejects(f.registry.prepareCommand(ctx,"avancada Q | A :: asset:menu-principal | B",{now:f.now,resolveAsset:async()=>{downloads++;return png();}}),/unavailable/);
 assert.equal(downloads,0);
 b.close();assert.equal(f.registry.commandAvailable(ctx),false);
});
