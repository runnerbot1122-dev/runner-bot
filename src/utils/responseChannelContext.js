"use strict";
// Only reuse the configured channel record, not channel IDs supplied by commands or AI.
function getChannelContext(){
 try{
  const ctx=require("./sendNYX").obterContextoNewsletter();
  return validateChannelContext(ctx);
 }catch{return null;}
}
function validateChannelContext(ctx){
 const info=ctx?.forwardedNewsletterMessageInfo;
 if(!info||typeof info.newsletterJid!=="string"||!/^\d+@newsletter$/.test(info.newsletterJid)||!Number.isSafeInteger(info.serverMessageId)||info.serverMessageId<=0||typeof info.newsletterName!=="string"||!info.newsletterName.trim()||info.newsletterName.length>200)return null;
 return {forwardingScore:1,isForwarded:true,forwardedNewsletterMessageInfo:{newsletterJid:info.newsletterJid,serverMessageId:info.serverMessageId,newsletterName:info.newsletterName,contentType:"UPDATE"}};
}
function withChannel(payload,context){
 const safe=validateChannelContext(context);
 if(!safe)return payload;
 // Preserve any existing quote/mention context; never mutate original payload or cached metadata.
 return {...payload,contextInfo:{...(payload.contextInfo||{}),...safe}};
}
module.exports={getChannelContext,validateChannelContext,withChannel};
