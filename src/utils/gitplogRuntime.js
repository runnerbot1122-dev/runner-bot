"use strict";
const {assertLiveSdkMode,SESSION}=require("./gitplogBootMode");
function runtimeProfile({sessionId,env=process.env}){
 if((env.RUNNER_SDK||"gitplog")!=="gitplog")throw Error("RUNNER_SDK_INVALID");
 if(env.RUNNER_GITPLOG_LIVE==="true"){
  assertLiveSdkMode(env);
  if(sessionId!==SESSION)throw Error("GITPLOG_SESSION_MISMATCH");
  return Object.freeze({provider:"gitplog",authPath:"src/sessions/"+SESSION,offlineOnly:false});
 }
 if(env.RUNNER_AUTH_STORE!=="local"||env.RUNNER_VAULT_SESSION_ID||env.BOT_DEV_POLL_ACCEPTANCE==="true"||env.BOT_DEV_POLL_NATIVE_BASELINE==="true")throw Error("GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED");
 if(sessionId!=="gitplog-candidate"||env.RUNNER_GITPLOG_PILOT_SESSION!==sessionId)throw Error("GITPLOG_SESSION_MISMATCH");
 return Object.freeze({provider:"gitplog",authPath:"src/sessions/gitplog-candidate",offlineOnly:true});
}
function validateRuntime({factory,sessionId,env=process.env,verify=fn=>require("./gitplogTablePilot").exactGitplogFactory(fn)}){const profile=runtimeProfile({sessionId,env});if(!verify(factory))throw Error("GITPLOG_IDENTITY_UNVERIFIED");return profile;}
function assertMayConnect(profile){if(!profile||profile.offlineOnly!==false||profile.provider!=="gitplog"||profile.authPath!=="src/sessions/"+SESSION)throw Error("GITPLOG_OFFLINE_MIGRATION_ONLY");}
module.exports={runtimeProfile,validateRuntime,assertMayConnect};
