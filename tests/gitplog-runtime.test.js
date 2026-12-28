"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validateRuntime,assertMayConnect}=require("../src/utils/gitplogRuntime");
const official=()=>{},gitplog=()=>{};
const candidateOnly=require("../src/utils/aiPollSdkVersion").selectedPackage()==="gitplog";
const verify=f=>f===gitplog,verifyOfficial=f=>f===official;
const local={RUNNER_SDK:"gitplog",RUNNER_AUTH_STORE:"local",RUNNER_GITPLOG_PILOT_SESSION:"gitplog-candidate"};
const check=(factory=gitplog,env=local,sessionId="gitplog-candidate")=>validateRuntime({factory,env,sessionId,verify,verifyOfficial});
test("default runtime matches the selected single SDK and enforces its startup contract",()=>{
 if(candidateOnly){
  assert.throws(()=>check(official,{},"main"),/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/);
  const r=check();assert.equal(r.provider,"gitplog");assert.equal(r.offlineOnly,true);
  assert.throws(()=>assertMayConnect(r),/GITPLOG_OFFLINE_MIGRATION_ONLY/);return;
 }
 const r=check(official,{},"main");
 assert.deepEqual(r,{provider:"baileys",authPath:"src/sessions/main",offlineOnly:false});
 assert.doesNotThrow(()=>assertMayConnect(r));
});
test("candidate requires explicit SDK identity and session",()=>{
 assert.throws(()=>check(gitplog,{}),candidateOnly?/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/:/GITPLOG_EXPLICIT_MODE_REQUIRED/);
 assert.throws(()=>check(official),/GITPLOG_IDENTITY_UNVERIFIED/);
 assert.throws(()=>check(gitplog,local,"main"),/GITPLOG_SESSION_MISMATCH/);
 assert.throws(()=>check(official,{RUNNER_GITPLOG_TABLE_PILOT:"true"}),candidateOnly?/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/:/GITPLOG_SDK_REQUIRED/);
});
test("candidate refuses remote auth or old poll pilots",()=>{
 for(const env of [{...local,RUNNER_AUTH_STORE:"supabase"},{...local,RUNNER_VAULT_SESSION_ID:"main"},{...local,BOT_DEV_POLL_ACCEPTANCE:"true"},{...local,BOT_DEV_POLL_NATIVE_BASELINE:"true"}])assert.throws(()=>check(gitplog,env),/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/);
});
test("candidate namespace is isolated and live socket is prohibited in this stage",()=>{
 const r=check();
 assert.equal(r.authPath,"src/sessions/gitplog-candidate");
 assert.equal(r.provider,"gitplog");
 assert.throws(()=>assertMayConnect(r),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
});

test("official boot and invalid candidate configuration never invoke candidate verifier",()=>{
 let calls=0;
 const validate=(factory,env,sessionId)=>validateRuntime({factory,env,sessionId,verifyOfficial,verify(){calls++;throw Error("candidate must not load");}});
 if(candidateOnly){
  assert.throws(()=>validate(official,{},"main"),/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/);
  assert.throws(()=>validate(gitplog,{...local,RUNNER_SDK:"baileys"},"gitplog-candidate"),/RUNNER_SDK_INVALID/);
  assert.throws(()=>validate(gitplog,{...local,RUNNER_AUTH_STORE:"supabase"},"gitplog-candidate"),/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/);
  assert.throws(()=>validate(gitplog,local,"main"),/GITPLOG_SESSION_MISMATCH/);
  assert.throws(()=>validate(gitplog,local,"../main"),/GITPLOG_SESSION_MISMATCH/);
  assert.equal(calls,0);return;
 }
 assert.equal(validate(official,{},"main").provider,"baileys");
 assert.throws(()=>validate(()=>{},{},"main"),/GITPLOG_EXPLICIT_MODE_REQUIRED/);
 assert.throws(()=>validate(gitplog,{...local,RUNNER_AUTH_STORE:"supabase"},"gitplog-candidate"),/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/);
 assert.throws(()=>validate(gitplog,local,"main"),/GITPLOG_SESSION_MISMATCH/);
 assert.throws(()=>validate(official,{},"../main"),/RUNNER_SESSION_INVALID/);
 assert.equal(calls,0);
});

test("both live entrypoints reject candidate mode before any persistent service is loaded",()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const {assertLiveSdkMode}=require("../src/utils/gitplogBootMode");
 if(candidateOnly)assert.throws(()=>assertLiveSdkMode({}),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
 else assert.equal(assertLiveSdkMode({}),"baileys");
 for(const entry of ["index.js","pairing-server.js"]){
  const source=fs.readFileSync(path.join(__dirname,"..",entry),"utf8");
  for(const mode of (candidateOnly?["gitplog","unknown","baileys"]:["gitplog","unknown"])){
   const calls=[];
   assert.throws(()=>vm.runInNewContext(source,{require(id){
    calls.push(id);
    if(id==="dotenv")return {config(){}};
    if(id==="./src/utils/gitplogBootMode")return {assertLiveSdkMode:()=>assertLiveSdkMode({RUNNER_SDK:mode})};
    throw Error("UNEXPECTED_LIVE_SERVICE");
   }}),mode==="gitplog"?/GITPLOG_OFFLINE_MIGRATION_ONLY/:/RUNNER_SDK_INVALID/);
   assert.deepEqual(calls,["dotenv","./src/utils/gitplogBootMode"]);
  }
 }
});

test("shared SDK loader returns exact selected provider and refuses candidate live boot before import",()=>{
 const {createSdkLoader}=require("../src/utils/gitplogSdkProfile");
 const shape=f=>({default:f,useMultiFileAuthState(){throw Error("auth forbidden");},fetchLatestWaWebVersion(){throw Error("network forbidden");},downloadMediaMessage(){},normalizeMessageContent(){},DisconnectReason:{loggedOut:401}});
 const officialSdk=shape(official),candidateSdk=shape(gitplog),calls=[];
 const loader=createSdkLoader({official:()=>{calls.push("official");return officialSdk;},candidate:()=>{calls.push("candidate");return candidateSdk;},verify,verifyOfficial});
 if(candidateOnly){
  assert.throws(()=>loader.load({sessionId:"main",env:{}}),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
  assert.throws(()=>loader.load({sessionId:"gitplog-candidate",env:local}),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
  assert.throws(()=>loader.load({sessionId:"main",env:local,purpose:"offline"}),/GITPLOG_SESSION_MISMATCH/);
  assert.throws(()=>loader.load({sessionId:"gitplog-candidate",env:{...local,RUNNER_SDK:"baileys"},purpose:"offline"}),/RUNNER_SDK_INVALID/);
  const selected=loader.load({sessionId:"gitplog-candidate",env:local,purpose:"offline"});
  assert.equal(selected.sdk,candidateSdk);assert.equal(selected.factory,gitplog);assert.equal(selected.runtime.offlineOnly,true);
  assert.deepEqual(calls,["candidate"]);
  const invalid=createSdkLoader({candidate:()=>({default:gitplog}),verify});
  assert.throws(()=>invalid.load({sessionId:"gitplog-candidate",env:local,purpose:"offline"}),/RUNNER_SDK_API_MISSING/);return;
 }
 assert.equal(loader.load({sessionId:"main",env:{}}).sdk,officialSdk);
 assert.throws(()=>loader.load({sessionId:"gitplog-candidate",env:local}),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
 assert.throws(()=>loader.load({sessionId:"main",env:local,purpose:"offline"}),/GITPLOG_SESSION_MISMATCH/);
 assert.throws(()=>loader.load({sessionId:"main",env:{},purpose:"offline"}),/GITPLOG_OFFLINE_PROFILE_REQUIRED/);
 const selected=loader.load({sessionId:"gitplog-candidate",env:local,purpose:"offline"});
 assert.equal(selected.sdk,candidateSdk);
 assert.equal(selected.factory,gitplog);
 assert.equal(selected.runtime.offlineOnly,true);
 assert.deepEqual(calls,["official","candidate"]);
 const invalid=createSdkLoader({official:()=>({default:official}),verifyOfficial});
 assert.throws(()=>invalid.load({sessionId:"main",env:{}}),/RUNNER_SDK_API_MISSING/);
});
