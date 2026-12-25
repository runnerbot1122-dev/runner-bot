"use strict";
const {performance}=require("node:perf_hooks");
const font=require("./fonteNYX");
const {getChannelContext,validateChannelContext,withChannel}=require("./responseChannelContext");

function formatPing(ms){
 const value=ms===null?"Calculando...":ms+" ms";
 return font("╭━━━〔 🏓 PONG! 〕━━━╮\n┃\n┃  ◈ STATUS » ONLINE\n┃  ◈ PING   » "+value+"\n┃\n╰━━━━━━〔 DEV EZ 〕━━━━━━╯");
}
function createPing({now=()=>performance.now(),channel=getChannelContext,log=code=>console.warn("[PING] "+code)}={}){
 return async ctx=>{
  const sock=ctx?.sock,chat=ctx?.chat;
  if(typeof sock?.sendMessage!=="function"||typeof chat!=="string"||!/^\d+(?:-\d+)?@(?:g\.us|s\.whatsapp\.net|lid)$/.test(chat))return {ok:false,code:"invalid_context"};
  let branding=null;
  try{branding=validateChannelContext(channel());}catch{}
  const initial=withChannel({text:formatPing(null)},branding);
  let result,start;
  try{
   start=now();
   result=await sock.sendMessage(chat,initial,...(ctx.message?.key?.id?[{quoted:ctx.message}]:[]));
  }catch{log("INITIAL_SEND_FAILED");return {ok:false,code:"initial_send_failed"};}
  const elapsed=now()-start;
  const key=result?.key;
  if(key?.remoteJid!==chat||key.fromMe!==true||typeof key.id!=="string"||!key.id){
   log("EDIT_KEY_UNVERIFIED");return {ok:false,code:"edit_key_unverified"};
  }
  if(!Number.isFinite(elapsed)||elapsed<0){
   log("CLOCK_UNAVAILABLE");return {ok:false,code:"clock_unavailable"};
  }
  const ms=Math.round(elapsed);
  try{
   await sock.sendMessage(chat,withChannel({text:formatPing(ms),edit:{...key}},branding));
  }catch{log("EDIT_SUBMISSION_FAILED");return {ok:false,code:"edit_submission_failed"};}
  return {ok:true,ms,delivery:"submitted_unverified"};
 };
}
module.exports={formatPing,createPing,runPing:createPing()};
