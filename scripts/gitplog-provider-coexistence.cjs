"use strict";
// Exercise the real, unmodified application source with both exact SDKs
// installed. Run exclusively in the existing network-disabled CI sandbox.
// No socket construction, auth-store operation, real account or network.
const assert=require("node:assert/strict");
const {loader}=require("../src/utils/gitplogSdkProfile");
const {sdkVersion,exactOfficialFactory}=require("../src/utils/aiPollSdkVersion");
const {verifyGitplogPoll}=require("../src/utils/gitplogPollVerifier");
const {verifyAdvancedPoll}=require("../src/utils/aiAdvancedPolls");
const {createPublicPollRegistry}=require("../src/utils/gitplogPublicPoll");
const {createPollRouter}=require("../src/utils/gitplogPollRouting");
const {handleBasicPoll}=require("../src/utils/gitplogPollCommand");
const now=()=>Date.parse("2026-01-01T00:00:00Z");
const env={RUNNER_SDK:"gitplog",RUNNER_AUTH_STORE:"local",RUNNER_GITPLOG_PILOT_SESSION:"gitplog-candidate"};
async function main(){
 const official=loader.load({sessionId:"main",env:{},purpose:"live"});
 const candidate=loader.load({sessionId:"gitplog-candidate",env,purpose:"offline"});
 assert.equal(official.sdk,require("@whiskeysockets/baileys"));
 assert.equal(candidate.sdk,require("gitplog"));
 assert.notEqual(official.factory,candidate.factory);
 assert.notEqual(official.sdk.proto.Message,candidate.sdk.proto.Message);
 assert.equal(sdkVersion(official.sdk),"7.2.1");
 assert.equal(exactOfficialFactory(candidate.factory),false);
 assert.throws(()=>sdkVersion(candidate.sdk),/codec_version_unverified/);
 assert.throws(()=>loader.load({sessionId:"gitplog-candidate",env,purpose:"live"}),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
 const snapshots=[official,candidate].map(({sdk})=>({codec:sdk.proto.Message.PollCreationMessage,encode:sdk.proto.Message.PollCreationMessage.encode,decode:sdk.proto.Message.PollCreationMessage.decode}));
 const basic={name:"Probe",values:["Alpha","Beta"],selectableCount:1};
 const extended={...basic,endDate:"2026-01-01T01:00:00.000Z",hideVoter:true,canAddOption:false};
 const submissions=[];
 const socket={async sendMessage(jid,content){
  assert.equal(jid,ctx.chat);
  const raw=await candidate.sdk.generateWAMessageContent(content,{});
  const codec=candidate.sdk.proto.Message;
  const bytes=Buffer.from(candidate.sdk.encodeWAMessage(raw));
  const pad=bytes.at(-1);
  assert.ok(pad>=1&&pad<=16&&bytes.subarray(-pad).every(x=>x===pad));
  const decoded=codec.decode(bytes.subarray(0,-pad));
  const key=Object.keys(decoded).find(k=>/^pollCreationMessage(?:V[0-9]+)?$/.test(k)&&decoded[k]);
  assert.ok(key);
  const poll=decoded[key];
  assert.equal(poll.name,basic.name);
  assert.deepEqual(poll.options.map(o=>o.optionName),basic.values);
  submissions.push(poll);
  return {status:"offline_serialized"};
 }};
 const chat="10000000000@s.whatsapp.net";
 const ctx={sock:socket,chat,sender:chat,sessionId:"gitplog-candidate",isOwner:true,isGroup:false,message:{key:{id:"synthetic",remoteJid:chat,fromMe:false}}};
 const registry=createPublicPollRegistry({commandDeliveryApproved:()=>true});
 const bound=registry.bind({socket,sdk:candidate.sdk,factory:candidate.factory,sessionId:ctx.sessionId,provider:"gitplog"});
 assert.ok(bound);bound.open();
 assert.equal((await verifyAdvancedPoll(basic,{baileys:official.sdk,now})).supported,true);
 assert.equal((await verifyGitplogPoll(extended,{baileys:candidate.sdk,now})).supported,true);
 const router=createPollRouter({env,getRegistry:()=>registry,verifyOfficial:()=>{throw Error("OFFICIAL_FALLBACK");},getCanary:()=>{throw Error("LEGACY_FALLBACK");}});
 assert.equal((await router.verify(extended,{ctx,now})).supported,true);
 const submit=await router.prepare(ctx,extended,{now});
 await submit();await assert.rejects(submit(),/unavailable/);
 assert.equal(Number(submissions[0].endTime),Date.parse(extended.endDate));
 assert.equal(submissions[0].hideParticipantName,true);
 assert.equal(submissions[0].allowAddOption,false);
 const ordinary=await handleBasicPoll(ctx,basic,{registry,env,now});
 assert.equal(ordinary.status,"submitted_unverified");
 assert.equal(submissions.length,2);
 bound.close();
 assert.equal((await router.verify(extended,{ctx,now})).supported,false);
 for(const s of snapshots){assert.equal(s.codec.encode,s.encode);assert.equal(s.codec.decode,s.decode);}
 assert.equal((await verifyAdvancedPoll(basic,{baileys:official.sdk,now})).supported,true);
 console.log("GITPLOG_REAL_SOURCE_COEXISTENCE_OK",JSON.stringify({official:"7.2.1",candidate:"1.1.1",distinctCodecs:true,officialStillWorks:true,sourceRewritten:false,offlineSerializations:submissions.length,liveConnectionBlocked:true,delivery:"not_tested"}));
}
main().catch(e=>{console.error("GITPLOG_REAL_SOURCE_COEXISTENCE_FAILED",String(e?.message||"").slice(0,240));process.exitCode=1;});
