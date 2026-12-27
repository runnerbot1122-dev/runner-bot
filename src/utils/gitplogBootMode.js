"use strict";
// Live entrypoints must reject the offline SDK before loading any SDK,
// manager, remote settings, auth store or pairing listener.
function assertLiveSdkMode(env=process.env){
 const provider=env.RUNNER_SDK||"baileys";
 if(provider==="gitplog")throw Error("GITPLOG_OFFLINE_MIGRATION_ONLY");
 if(provider!=="baileys")throw Error("RUNNER_SDK_INVALID");
 return provider;
}
module.exports={assertLiveSdkMode};
