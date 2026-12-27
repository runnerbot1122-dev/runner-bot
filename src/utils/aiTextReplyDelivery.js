"use strict";
// One successful conversational text response, with the existing configured
// channel attribution and current-sender mention. No model-supplied context.
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {getChannelContext,withChannel}=require("./responseChannelContext");
const {mentionTarget}=require("./aiReplyPersonalization");
function createTextDelivery({channel=getChannelContext,authorize=allowedOwnerChat}={}){
 return async function sendText(ctx,payload){
  if(typeof payload?.text!=="string"||!payload.text.trim()||payload.text.length>4000)throw Object.assign(Error("invalid_response"),{code:"invalid_response"});
  const text=payload.text,target=mentionTarget(ctx);
  const tagged=target&&Array.isArray(payload.mentions)&&payload.mentions.length===1&&payload.mentions[0]===target&&text.startsWith("@"+target.split("@")[0]+", ");
  const clean=tagged?{text,mentions:[target]}:{text};
  let branding=null;
  if(ctx.naturalOwnerVerified===true&&!ctx.isCommand&&!ctx.isInternal&&!ctx.aiToolCall&&authorize(ctx)){
   try{branding=channel();}catch{}
  }
  try{return await ctx.sock.sendMessage(ctx.chat,withChannel(clean,branding),{quoted:ctx.message});}
  catch{throw Object.assign(Error("Reply submission uncertain"),{code:"ai_reply_submission_uncertain"});}
 };
}
module.exports={createTextDelivery,sendText:createTextDelivery()};
