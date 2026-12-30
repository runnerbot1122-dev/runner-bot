"use strict";
// Only actual message metadata authorizes a target, never model-generated JIDs.
const META="867051314767696@bot";
function jid(value){
 if(typeof value!=="string")return "";
 const m=/^(\d{5,20})(?::\d{1,5})?@(s\.whatsapp\.net|c\.us|lid|bot)$/.exec(value);
 if(!m)return "";
 const id=m[1]+"@"+(m[2]==="c.us"?"s.whatsapp.net":m[2]);
 return m[2]==="bot"&&id!==META?"":id;
}
function buildPayload(ctx,payload){
 let text=payload.text;
 if(typeof text!=="string"||!/@\d{5,}/.test(text))return {text};
 const k=ctx?.message?.key;
 const trusted=ctx?.isGroup===true&&/^\d+(?:-\d+)?@g\.us$/.test(ctx.chat||"")&&k?.remoteJid===ctx.chat&&k.fromMe===false&&!ctx.isInternal&&!ctx.isCommand&&!ctx.aiToolCall;
 const targets=new Map(),ambiguous=new Set();
 function add(raw){
  const id=jid(raw);if(!id)return;
  const n=id.split("@")[0];
  if(targets.has(n)&&targets.get(n)!==id)ambiguous.add(n);
  else targets.set(n,id);
 }
 if(trusted){
  const own=new Set([ctx.sock?.user?.id,ctx.sock?.user?.lid,ctx.sock?.user?.jid].map(jid).filter(Boolean));
  const m=ctx.message.message;
  const info=require("./aiOrdinaryContext").contextNode(m);
  // Current-message targets only. Quoted content and arbitrary model arrays
  // must never create new notifications. Limit notifications per reply.
  if(Array.isArray(info?.mentionedJid))for(const id of info.mentionedJid.slice(0,20))if(!own.has(jid(id)))add(id);
  const sender=jid(ctx.sender);
  if(sender&&[jid(k.participant),jid(k.participantAlt)].includes(sender)&&!own.has(sender))add(sender);
 }
 const used=new Set();
 // Code and links are not a mention surface. Don't edit their contents.
 if(text.includes("\x60")||/https?:\/\//i.test(text)){
  return {text};
 }
 text=text.replace(/@(\d{5,20})(?!\d)(?:@(s\.whatsapp\.net|c\.us|lid|bot))?/g,(token,n,domain)=>{
  const id=targets.get(n);
  if(!trusted||!id||ambiguous.has(n)||(domain&&jid(n+"@"+domain)!==id)||(!used.has(id)&&used.size>=5))return n===META.split("@")[0]?"Meta AI":"essa pessoa";
  used.add(id);return "@"+n;
 });
 return used.size?{text,mentions:[...used]}:{text};
}
module.exports={buildPayload};
