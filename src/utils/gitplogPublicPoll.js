"use strict";
// Public SDK path only. No legacy codec patch or alternate transport.
// The application bridge remains responsible for approval and timeout handling.
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {validateAdvancedPoll,sendContent}=require("./aiAdvancedPolls");
const {verifyGitplogPoll}=require("./gitplogPollVerifier");
const {probeGitplogCapabilities}=require("./gitplogCapabilities");
const {prepareImagePoll}=require("./gitplogPollImages");
const {parseAdvancedPollCommand,prepareParsedImagePoll}=require("./gitplogPollInput");
const {exactGitplogFactory}=require("./gitplogTablePilot");
function createPublicPollRegistry({authorize=allowedOwnerChat,verifyFactory=exactGitplogFactory,verify=verifyGitplogPoll,imageDeliveryApproved=()=>false,capabilityProbe=probeGitplogCapabilities,commandDeliveryApproved=()=>false}={}){
 const bindings=new WeakMap();
 function bind({socket,sdk,factory,sessionId,provider,env=process.env}){
  let approved=sessionId==="gitplog-candidate";
  if(!approved&&sessionId==="local-session-nova"){try{approved=require("./gitplogBootMode").assertLiveSdkMode(env)==="gitplog";}catch{}}
  if(provider!=="gitplog"||!approved||!socket||typeof socket!=="object"||
    !sdk||!(factory===sdk.default||factory===sdk.makeWASocket)||!verifyFactory(factory)||
    typeof socket.sendMessage!=="function"||bindings.has(socket))return null;
  const state={socket,sdk,sessionId,send:socket.sendMessage,open:false,closed:false};
  bindings.set(socket,state);
  return Object.freeze({open(){if(!state.closed)state.open=true;},close(){state.closed=true;state.open=false;}});
 }
 function has(socket){return Boolean(socket&&bindings.has(socket));}
 function check(ctx,state){
  return state&&state.open&&!state.closed&&ctx?.sock===state.socket&&ctx.sessionId===state.sessionId&&
   ctx.message?.key?.fromMe===false&&typeof ctx.message.key.id==="string"&&ctx.message.key.id.length>0&&
   ctx.message.key.remoteJid===ctx.chat&&!ctx.isInternal&&ctx.aiToolCall!==true&&authorize(ctx)&&state.socket.sendMessage===state.send;
 }
 async function verifyFor(ctx,p,{now=Date.now}={}){
  const state=bindings.get(ctx?.sock);
  if(!check(ctx,state))return {supported:false};
  const poll=validateAdvancedPoll(p,{now});
  const result=await verify(poll,{baileys:state.sdk,now});
  return check(ctx,state)&&result?.supported===true?{supported:true,unsupported:[]}:{supported:false};
 }
 async function capabilitiesFor(ctx,{now=Date.now}={}){
  const state=bindings.get(ctx?.sock);
  if(!check(ctx,state)||ctx.isGroup!==false||ctx.sender!==ctx.chat||ctx.isInternal||ctx.aiToolCall===true)throw Error("gitplog_capabilities_unavailable");
  const scope={chat:ctx.chat,sender:ctx.sender,id:ctx.message.key.id,sessionId:ctx.sessionId};
  const current=()=>check(ctx,state)&&ctx.isGroup===false&&!ctx.isInternal&&ctx.aiToolCall!==true&&ctx.chat===scope.chat&&ctx.sender===scope.sender&&ctx.message.key.id===scope.id&&ctx.sessionId===scope.sessionId;
  const report=await capabilityProbe({baileys:state.sdk,now,verify,current});
  if(!current())throw Error("gitplog_capabilities_unavailable");
  return report;
 }
 async function prepare(ctx,p,{now=Date.now}={}){
  const state=bindings.get(ctx?.sock);
  if(!check(ctx,state))throw Error("gitplog_poll_unavailable");
  const poll=validateAdvancedPoll(p,{now});
  const scope={chat:ctx.chat,sender:ctx.sender,sessionId:ctx.sessionId,id:ctx.message.key.id};
  const current=()=>check(ctx,state)&&ctx.chat===scope.chat&&ctx.sender===scope.sender&&ctx.sessionId===scope.sessionId&&ctx.message.key.id===scope.id;
  if(!(await verifyFor(ctx,poll,{now})).supported||!current())throw Error("gitplog_poll_fields_unverified");
  const content=sendContent(poll,{now});
  let used=false;
  return async()=>{
   if(used||!current())throw Error("gitplog_poll_unavailable");
   // Validate expiration again before submission, and never retry on uncertainty.
   validateAdvancedPoll(poll,{now});
   used=true;
   return state.send.call(state.socket,scope.chat,content);
  };
 }
 // Candidate image adapter; default approval is deliberately closed. No
 // production call site supplies an approval or a trusted asset resolver.
 async function prepareImage(ctx,input,{resolveAsset,now=Date.now}={}){
  const state=bindings.get(ctx?.sock);
  if(!check(ctx,state)||imageDeliveryApproved(ctx)!==true||typeof state.sdk.generateWAMessageFromImagePoll!=="function")throw Error("gitplog_image_poll_unavailable");
  const scope={chat:ctx.chat,sender:ctx.sender,sessionId:ctx.sessionId,id:ctx.message.key.id};
  const current=()=>check(ctx,state)&&imageDeliveryApproved(ctx)===true&&ctx.chat===scope.chat&&ctx.sender===scope.sender&&ctx.sessionId===scope.sessionId&&ctx.message.key.id===scope.id;
  const content=await prepareImagePoll(input,{resolveAsset:async id=>{
   if(!current())throw Error("gitplog_image_poll_unavailable");
   if(typeof resolveAsset!=="function")throw Error("poll_asset_resolver_required");
   return resolveAsset(id,ctx);
  },now});
  if(!current())throw Error("gitplog_image_poll_unavailable");
  const textProjection={...content.poll,values:content.poll.values.map(v=>typeof v==="string"?v:v.name)};
  if(textProjection.endDate instanceof Date)textProjection.endDate=textProjection.endDate.toISOString();
  const validated=validateAdvancedPoll(textProjection,{now});
  if(!(await verifyFor(ctx,validated,{now})).supported||!current())throw Error("gitplog_poll_fields_unverified");
  let used=false;
  return async()=>{
   if(used||!current())throw Error("gitplog_image_poll_unavailable");
   validateAdvancedPoll(validated,{now});
   used=true; // Multi-message submission can fail partially. Never auto-retry.
   return state.send.call(state.socket,scope.chat,content);
  };
 }

 // Application command integration: independent explicit approval remains
 // closed in the singleton. No SDK pairing or release approval is implied.
 function commandAvailable(ctx){
  const state=bindings.get(ctx?.sock);
  return Boolean(check(ctx,state)&&commandDeliveryApproved(ctx)===true);
 }
 async function prepareCommand(ctx,text,{now=Date.now,resolveAsset,resolveRemote}={}){
  const state=bindings.get(ctx?.sock);
  if(!commandAvailable(ctx))throw Error("gitplog_command_unavailable");
  const scope={chat:ctx.chat,sender:ctx.sender,sessionId:ctx.sessionId,id:ctx.message.key.id};
  const parsed=parseAdvancedPollCommand(text,{now});
  const hasImages=parsed.values.some(v=>typeof v==="object");
  const current=()=>commandAvailable(ctx)&&ctx.sock===state.socket&&ctx.chat===scope.chat&&ctx.sender===scope.sender&&ctx.sessionId===scope.sessionId&&ctx.message.key.id===scope.id&&(!hasImages||(imageDeliveryApproved(ctx)===true&&typeof state.sdk.generateWAMessageFromImagePoll==="function"));
  if(!current())throw Error("gitplog_command_unavailable");
  const content=hasImages?await prepareParsedImagePoll(parsed,{now,resolveAsset,resolveRemote,current}):sendContent(parsed,{now});
  const projection={...parsed,values:parsed.values.map(v=>typeof v==="string"?v:v.name)};
  const validated=validateAdvancedPoll(projection,{now});
  if(!current()||!(await verifyFor(ctx,validated,{now})).supported||!current())throw Error("gitplog_poll_fields_unverified");
  let used=false;
  return async()=>{
   if(used||!current())throw Error("gitplog_command_unavailable");
   validateAdvancedPoll(validated,{now});
   used=true;
   return state.send.call(state.socket,scope.chat,content);
  };
 }
 return Object.freeze({bind,has,verifyFor,capabilitiesFor,prepare,prepareImage,commandAvailable,prepareCommand});
}
// The migrated live session can submit owner-requested text polls using
// the already verified public SDK path. Candidate sessions remain closed.
function liveTextPollApproved(ctx,env=process.env){
 if(ctx?.sessionId!==require("./gitplogBootMode").SESSION)return false;
 try{return require("./gitplogBootMode").assertLiveSdkMode(env)==="gitplog";}catch{return false;}
}
const registry=createPublicPollRegistry({commandDeliveryApproved:liveTextPollApproved});
module.exports={createPublicPollRegistry,registry,liveTextPollApproved};
