"use strict";
// Public SDK path only. No legacy codec patch or alternate transport.
// The application bridge remains responsible for approval and timeout handling.
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {validateAdvancedPoll,sendContent}=require("./aiAdvancedPolls");
const {verifyGitplogPoll}=require("./gitplogPollVerifier");
const {exactGitplogFactory}=require("./gitplogTablePilot");
function createPublicPollRegistry({authorize=allowedOwnerChat,verifyFactory=exactGitplogFactory,verify=verifyGitplogPoll}={}){
 const bindings=new WeakMap();
 function bind({socket,sdk,factory,sessionId,provider}){
  if(provider!=="gitplog"||sessionId!=="gitplog-candidate"||!socket||typeof socket!=="object"||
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
   ctx.message.key.remoteJid===ctx.chat&&authorize(ctx)&&state.socket.sendMessage===state.send;
 }
 async function verifyFor(ctx,p,{now=Date.now}={}){
  const state=bindings.get(ctx?.sock);
  if(!check(ctx,state))return {supported:false};
  const poll=validateAdvancedPoll(p,{now});
  const result=await verify(poll,{baileys:state.sdk,now});
  return check(ctx,state)&&result?.supported===true?{supported:true,unsupported:[]}:{supported:false};
 }
 async function prepare(ctx,p,{now=Date.now}={}){
  const state=bindings.get(ctx?.sock);
  if(!check(ctx,state))throw Error("gitplog_poll_unavailable");
  const poll=validateAdvancedPoll(p,{now});
  const scope={chat:ctx.chat,sender:ctx.sender,sessionId:ctx.sessionId};
  if(!(await verifyFor(ctx,poll,{now})).supported)throw Error("gitplog_poll_fields_unverified");
  const content=sendContent(poll,{now});
  let used=false;
  return async()=>{
   if(used||!check(ctx,state)||ctx.chat!==scope.chat||ctx.sender!==scope.sender||ctx.sessionId!==scope.sessionId)throw Error("gitplog_poll_unavailable");
   // Validate expiration again before submission, and never retry on uncertainty.
   validateAdvancedPoll(poll,{now});
   used=true;
   return state.send.call(state.socket,scope.chat,content);
  };
 }
 return Object.freeze({bind,has,verifyFor,prepare});
}
const registry=createPublicPollRegistry();
module.exports={createPublicPollRegistry,registry};
