"use strict";
function assertLiveSdkMode(env=process.env){if((env.RUNNER_SDK||"gitplog")!=="gitplog")throw Error("RUNNER_SDK_INVALID");throw Error("GITPLOG_OFFLINE_MIGRATION_ONLY");}
module.exports={assertLiveSdkMode};
