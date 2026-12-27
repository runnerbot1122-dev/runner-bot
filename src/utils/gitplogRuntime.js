"use strict";
// Select and validate SDK identity before any connection or auth-store operation.
// Gitplog stays offline in this migration stage. Production still uses Baileys.
const {exactOfficialFactory}=require("./aiPollSdkVersion");
function runtimeProfile({sessionId,env=process.env}){
 const mode=env.RUNNER_SDK||"baileys";
 if(mode!=="baileys"&&mode!=="gitplog")throw Error("RUNNER_SDK_INVALID");
 if(typeof sessionId!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(sessionId))throw Error("RUNNER_SESSION_INVALID");
 if(mode==="baileys"){
  if(env.RUNNER_GITPLOG_TABLE_PILOT==="true")throw Error("GITPLOG_SDK_REQUIRED");
  return Object.freeze({provider:"baileys",authPath:"src/sessions/"+sessionId,offlineOnly:false});
 }
 if(env.RUNNER_AUTH_STORE!=="local"||env.RUNNER_VAULT_SESSION_ID||env.BOT_DEV_POLL_ACCEPTANCE==="true"||env.BOT_DEV_POLL_NATIVE_BASELINE==="true")throw Error("GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED");
 if(sessionId!=="gitplog-candidate"||env.RUNNER_GITPLOG_PILOT_SESSION!==sessionId)throw Error("GITPLOG_SESSION_MISMATCH");
 return Object.freeze({provider:"gitplog",authPath:"src/sessions/gitplog-candidate",offlineOnly:true});
}
function validateRuntime({factory,sessionId,env=process.env,verify=fn=>require("./gitplogTablePilot").exactGitplogFactory(fn),verifyOfficial=exactOfficialFactory}){
 const profile=runtimeProfile({sessionId,env});
 if(profile.provider==="baileys"){
  if(!verifyOfficial(factory))throw Error("GITPLOG_EXPLICIT_MODE_REQUIRED");
 }else if(!verify(factory))throw Error("GITPLOG_IDENTITY_UNVERIFIED");
 return profile;
}
function assertMayConnect(runtime){
 if(runtime.offlineOnly)throw Error("GITPLOG_OFFLINE_MIGRATION_ONLY");
}
module.exports={runtimeProfile,validateRuntime,assertMayConnect};
