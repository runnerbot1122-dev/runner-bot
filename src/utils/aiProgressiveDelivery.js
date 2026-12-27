"use strict";
// Progressive presentation of completed model output, NOT token streaming.
// No provider calls, tool execution, or editing of user messages.
const {setTimeout:sleep}=require("node:timers/promises");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {getChannelContext,validateChannelContext,withChannel}=require("./responseChannelContext");
const words=new Intl.Segmenter("pt-BR",{granularity:"word"});
const MAX_TEXT=4000,MIN_PROGRESSIVE=240,MAX_FRAMES=3;
function splitResponse(text){
 if(typeof text!=="string"||!text.trim()||text.length>MAX_TEXT)throw Error("invalid_response");
 // Keep links, code, WhatsApp formatting, and possible mentions atomic.
 if(text.length<MIN_PROGRESSIVE||/[\x60*_~@]|https?:\/\/|www\.|[\u202a-\u202e\u2066-\u2069]/iu.test(text))return [text];
 const boundaries=[...words.segment(text)].map(v=>v.index+v.segment.length).filter(i=>i>=80&&i<text.length-60&&/\s/u.test(text[i-1]));
 const desired=text.length<650?2:MAX_FRAMES;
 const frames=[];let prior=0;
 for(let i=1;i<desired;i++){
  const target=Math.floor(text.length*i/desired);
  const candidates=boundaries.filter(n=>n>prior+60&&n<text.length-60);
  if(!candidates.length)break;
  const cut=candidates.reduce((best,n)=>Math.abs(n-target)<Math.abs(best-target)?n:best);
  frames.push(text.slice(0,cut));prior=cut;
 }
 frames.push(text);return frames;
}
function verifiedKey(key,chat){return key?.remoteJid===chat&&key.fromMe===true&&typeof key.id==="string"&&key.id?{...key}:undefined;}
function createDelivery({authorize=allowedOwnerChat,channel=getChannelContext,wait=sleep,log=code=>console.log("[AI:progressive] "+code)}={}){
 let active=false;
 return async (ctx,text,{mentions}={})=>{
  const frames=splitResponse(text);
  // Personalization may provide at most the verified current sender.
  // Mentions are atomic and cannot appear in edited partial messages.
  const target=require("./aiReplyPersonalization").mentionTarget(ctx);
  const tagged=target&&Array.isArray(mentions)&&mentions.length===1&&mentions[0]===target&&text.startsWith("@"+target.split("@")[0]+", ");
  const singlePayload=tagged?{text,mentions:[target]}:{text};
  const eligible=ctx?.naturalOwnerVerified===true&&ctx?.isInternal!==true&&ctx?.aiToolCall!==true&&authorize(ctx);
  const branding=eligible?validateChannelContext(channel()):null;
  const send=(payload,quote)=>ctx.sock.sendMessage(ctx.chat,withChannel(payload,branding),...(quote?[{quoted:ctx.message}]:[]));
  // Never delay or alter routing for others, short replies, or concurrent conversations.
  if(!eligible||active||frames.length===1){
   try{const result=await send(singlePayload,true);return {ok:true,format:"text",key:verifiedKey(result?.key,ctx.chat)};}
   catch{log("SEND_FAILED");return {ok:false,code:"send_failed"};}
  }
  active=true;
  try{
   let sent;
   try{sent=await send({text:frames[0]},true);}
   catch{log("INITIAL_SEND_FAILED");return {ok:false,code:"initial_send_failed"};}
   const key=sent?.key;
   if(key?.remoteJid!==ctx.chat||key.fromMe!==true||typeof key.id!=="string"||!key.id){log("EDIT_KEY_UNVERIFIED");return {ok:false,code:"edit_key_unverified"};}
   const ownKey={...key};let edits=0;
   for(const frame of frames.slice(1)){
    try{await wait(1500);await send({text:frame,edit:ownKey},false);edits++;}
    catch{log("EDIT_SUBMISSION_FAILED");return {ok:false,code:"edit_submission_failed",edits};}
   }
   log("COMPLETED_TEXT_EDITS "+edits);
   return {ok:true,format:"progressive",edits,key:ownKey};
  }finally{active=false;}
 };
}
module.exports={splitResponse,createDelivery,deliver:createDelivery()};
