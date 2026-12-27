"use strict";
// Explicit provider selection shared by the real connection module and the
// isolated candidate executable. Neither profile changes another SDK's codec.
const {runtimeProfile,validateRuntime,assertMayConnect}=require("./gitplogRuntime");
function createSdkLoader({official=()=>require("@whiskeysockets/baileys"),candidate=()=>require("gitplog"),verifyOfficial,verify}={}){
 function load({sessionId,env=process.env,purpose="live"}){
  if(purpose!=="live"&&purpose!=="offline")throw Error("RUNNER_SDK_PURPOSE_INVALID");
  const profile=runtimeProfile({sessionId,env});
  if(purpose==="live")assertMayConnect(profile);
  else if(profile.provider!=="gitplog")throw Error("GITPLOG_OFFLINE_PROFILE_REQUIRED");
  const sdk=profile.provider==="gitplog"?candidate():official();
  const factory=sdk?.default||sdk?.makeWASocket;
  const runtime=validateRuntime({factory,sessionId,env,verify,verifyOfficial});
  for(const name of ["useMultiFileAuthState","fetchLatestWaWebVersion","downloadMediaMessage","normalizeMessageContent"]){
   if(typeof sdk?.[name]!=="function")throw Error("RUNNER_SDK_API_MISSING");
  }
  if(!sdk.DisconnectReason||typeof sdk.DisconnectReason.loggedOut!=="number")throw Error("RUNNER_SDK_API_MISSING");
  return Object.freeze({runtime,sdk,factory});
 }
 return Object.freeze({load});
}
const loader=createSdkLoader();
module.exports={createSdkLoader,loader};
