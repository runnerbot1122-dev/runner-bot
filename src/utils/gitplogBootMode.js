"use strict";
const SESSION="local-session-nova";
function assertLiveSdkMode(env=process.env){
 if((env.RUNNER_SDK||"gitplog")!=="gitplog")throw Error("RUNNER_SDK_INVALID");
 if(env.RUNNER_GITPLOG_LIVE!=="true")throw Error("GITPLOG_OFFLINE_MIGRATION_ONLY");
 if(env.RUNNER_SDK!=="gitplog"||env.RUNNER_HOST!=="altare"||env.RUNNER_ALTARE_LIVE!=="true"||env.RUNNER_ALTARE_PAIRING!=="false"||env.RUNNER_AUTH_STORE!=="local"||env.RUNNER_SETTINGS_STORE!=="supabase"||env.RUNNER_GITPLOG_LIVE_SESSION!==SESSION||!(/^[A-Za-z0-9_-]{1,128}$/).test(env.RUNNER_VAULT_SESSION_ID||"")||env.BOT_DEV_POLL_ACCEPTANCE==="true"||env.BOT_DEV_POLL_NATIVE_BASELINE==="true")throw Error("GITPLOG_LIVE_PROFILE_INVALID");
 return "gitplog";
}
module.exports={assertLiveSdkMode,SESSION};
