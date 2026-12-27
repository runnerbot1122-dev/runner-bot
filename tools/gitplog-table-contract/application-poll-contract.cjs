"use strict";
// Exercise the actual Runner command/console adapter against the pinned native
// SDK, not a rewritten Baileys test. The sink only serializes synthetic data.
// Run exclusively in the existing network-disabled, read-only CI container.
const assert=require("node:assert/strict");
const {loader}=require("./src/utils/gitplogSdkProfile");
const {createPublicPollRegistry}=require("./src/utils/gitplogPublicPoll");
const {createPollRouter}=require("./src/utils/gitplogPollRouting");
const {handleAdvancedPoll,handleBasicPoll}=require("./src/utils/gitplogPollCommand");
const {assertMayConnect}=require("./src/utils/gitplogRuntime");
const now=()=>Date.parse("2026-01-01T00:00:00.000Z");
const env={RUNNER_SDK:"gitplog",RUNNER_AUTH_STORE:"local",RUNNER_GITPLOG_PILOT_SESSION:"gitplog-candidate"};
const {runtime,sdk,factory}=loader.load({sessionId:"gitplog-candidate",env,purpose:"offline"});
const codec=sdk.proto.Message;
const cases=[];
async function main(){
 assert.throws(()=>assertMayConnect(runtime),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
 let captured=[];
 const socket={async sendMessage(jid,content){
  assert.equal(jid,ctx.chat);
  const raw=await sdk.generateWAMessageContent(content,{});
  const padded=Buffer.from(sdk.encodeWAMessage(raw));
  const n=padded.at(-1);
  assert.ok(n>=1&&n<=16&&padded.subarray(-n).every(x=>x===n));
  const decoded=codec.decode(padded.subarray(0,-n));
  const keys=Object.keys(decoded).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&decoded[k]);
  assert.equal(keys.length,1);
  captured.push(decoded[keys[0]]);
  return {status:"offline_serialized"};
 }};
 const chat="10000000000@s.whatsapp.net";
 const ctx={sock:socket,chat,sender:chat,isOwner:true,isGroup:false,sessionId:runtime.authPath.split("/").at(-1),message:{key:{id:"synthetic",remoteJid:chat,fromMe:false}}};
 const registry=createPublicPollRegistry({commandDeliveryApproved:()=>true});
 const binding=registry.bind({socket,sdk,factory,sessionId:ctx.sessionId,provider:runtime.provider});
 assert.ok(binding);binding.open();
 const router=createPollRouter({env,getRegistry:()=>registry,verifyOfficial(){throw Error("OFFICIAL_FALLBACK");},getCanary(){throw Error("LEGACY_FALLBACK");}});
 const poll={name:"Preferência",values:["Alpha","Beta"],selectableCount:1,hideVoter:true,canAddOption:false,endDate:"2026-01-01T01:00:00.000Z"};
 assert.equal((await router.verify(poll,{ctx,now})).supported,true);
 const submit=await router.prepare(ctx,poll,{now});
 assert.equal(captured.length,0);await submit();
 assert.equal(captured.length,1);
 await assert.rejects(submit(),/unavailable/);
 cases.push("console_native_serialization");
 const command=await handleAdvancedPoll(ctx,"avancada Preferência | Alpha | Beta --select 1 --end 1h --hide-voter --no-add-option",{registry,now});
 assert.equal(command.status,"submitted_unverified");
 assert.equal(command.result.status,"offline_serialized");
 assert.equal(captured.length,2);
 for(const p of captured){
  assert.equal(p.name,poll.name);
  assert.deepEqual(p.options.map(x=>x.optionName),poll.values);
  assert.equal(p.selectableOptionsCount,1);
  assert.equal(p.hideParticipantName,true);assert.equal(p.allowAddOption,false);
  assert.equal(Number(p.endTime),Date.parse(poll.endDate));
 }
 cases.push("command_native_serialization");
 const basic={name:poll.name,values:poll.values,selectableCount:1};
 const normal=await handleBasicPoll(ctx,basic,{registry,env,now});
 assert.equal(normal.status,"submitted_unverified");
 assert.equal(normal.result.status,"offline_serialized");
 assert.equal(captured.length,3);
 const plain=captured[2];
 assert.equal(plain.name,basic.name);
 assert.deepEqual(plain.options.map(x=>x.optionName),basic.values);
 assert.equal(plain.selectableOptionsCount,1);
 assert.equal(plain.hideParticipantName,false);
 assert.equal(plain.allowAddOption,false);
 assert.equal(Object.hasOwn(plain,"endTime"),false);
 cases.push("ordinary_command_native_serialization");
 binding.close();
 assert.equal((await router.verify(poll,{ctx,now})).supported,false);
 await assert.rejects(router.prepare(ctx,poll,{now}),/unavailable/);
 const denied=await handleAdvancedPoll({...ctx,isOwner:false},"avancada Q | A | B",{registry,now});
 assert.match(denied.text,/dono autorizado/);
 assert.match((await handleBasicPoll(ctx,basic,{registry,env,now})).text,/indisponíveis/);
 assert.equal(captured.length,3);
 cases.push("closed_binding_no_fallback");
 console.log("GITPLOG_APPLICATION_POLL_CONTRACT_OK",JSON.stringify({cases,serializations:captured.length,realSocket:false,credentials:false,delivery:"not_tested"}));
}
main().catch(e=>{console.error("GITPLOG_APPLICATION_POLL_CONTRACT_FAILED",String(e?.message||"").slice(0,250));process.exitCode=1;});
