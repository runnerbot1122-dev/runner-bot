"use strict";
// Native text edits pilot. No provider calls, raw protocol objects, or arbitrary destinations.
const {setTimeout:sleep}=require("node:timers/promises");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {getChannelContext,validateChannelContext,withChannel}=require("./responseChannelContext");
const DEMO=Object.freeze([
 "🧪 Teste de resposta progressiva",
 "🧪 Teste de resposta progressiva\n\nA primeira mensagem foi enviada.",
 "🧪 Teste de resposta progressiva\n\nA primeira mensagem foi enviada.\nA mesma mensagem recebeu uma edição.",
 "🧪 Teste de resposta progressiva\n\nA primeira mensagem foi enviada.\nA mesma mensagem recebeu uma edição.\n\n✅ Teste concluído."
]);
function validFrames(frames){
 return Array.isArray(frames)&&frames.length>=2&&frames.length<=4&&frames.every((s,i)=>typeof s==="string"&&s.trim()&&s.length<=1000&&(!i||(s.length>frames[i-1].length&&s.startsWith(frames[i-1]))));
}
function createProgressivePilot({authorize=allowedOwnerChat,wait=sleep,log=code=>console.log("[PROGRESSIVE] "+code),channel=getChannelContext}={}){
 let active=false;
 return async function run(ctx,frames=DEMO){
  if(ctx?.isInternal||ctx?.aiToolCall===true||!authorize(ctx)||!ctx?.message?.key?.id||typeof ctx.sock?.sendMessage!=="function")return {ok:false,code:"forbidden"};
  if(!validFrames(frames))return {ok:false,code:"invalid_frames"};
  if(active)return {ok:false,code:"busy"};
  active=true;
  try{
   const branding=validateChannelContext(channel());
   let result;
   try{result=await ctx.sock.sendMessage(ctx.chat,withChannel({text:frames[0]},branding),{quoted:ctx.message});}
   catch{log("INITIAL_SEND_FAILED");return {ok:false,code:"initial_send_failed"};}
   const key=result?.key;
   if(key?.remoteJid!==ctx.chat||key.fromMe!==true||typeof key.id!=="string"||!key.id){log("EDIT_KEY_UNVERIFIED");return {ok:false,code:"edit_key_unverified"};}
   // Do not edit any other message or retry a submission whose status is uncertain.
   const ownKey={...key};
   let edits=0;
   for(const frame of frames.slice(1)){
    try{await wait(1500);await ctx.sock.sendMessage(ctx.chat,withChannel({text:frame,edit:ownKey},branding));edits++;}
    catch{log("EDIT_SUBMISSION_FAILED");return {ok:false,code:"edit_submission_failed",edits};}
   }
   log("EDIT_SUBMITTED "+edits);
   return {ok:true,edits,delivery:"not_verified"};
  }finally{active=false;}
 };
}
module.exports={DEMO,validFrames,createProgressivePilot,runProgressivePilot:createProgressivePilot()};
