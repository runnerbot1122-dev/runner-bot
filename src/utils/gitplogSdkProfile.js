"use strict";
const {runtimeProfile,validateRuntime,assertMayConnect}=require("./gitplogRuntime");
function createSdkLoader({candidate=()=>require("gitplog"),verify}={}){
 function load({sessionId,env=process.env,purpose="live"}){
  if(purpose!=="live"&&purpose!=="offline")throw Error("RUNNER_SDK_PURPOSE_INVALID");
  if(purpose==="live")assertMayConnect();
  runtimeProfile({sessionId,env});const sdk=candidate(),factory=sdk?.default||sdk?.makeWASocket;
  const runtime=validateRuntime({factory,sessionId,env,verify});
  for(const name of ["useMultiFileAuthState","fetchLatestWaWebVersion","downloadMediaMessage","normalizeMessageContent"])if(typeof sdk?.[name]!=="function")throw Error("RUNNER_SDK_API_MISSING");
  if(!sdk.DisconnectReason||typeof sdk.DisconnectReason.loggedOut!=="number")throw Error("RUNNER_SDK_API_MISSING");
  return Object.freeze({runtime,sdk,factory});
 }return Object.freeze({load});
}
module.exports={createSdkLoader,loader:createSdkLoader()};
