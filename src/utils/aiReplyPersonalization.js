"use strict";
// Delivery-only personalization: the model never supplies names or mention IDs.
// No contact lookup, extra notification, persistent profile or tool invocation.
const {normalizeJid}=require("./aiChatbot");
const {scopeFor}=require("./aiMemory");
const COOLDOWN=5*60*1000,MAX_SCOPES=1000,PROBABILITY=0.20;
function senderIdentity(ctx){
 const key=ctx?.message?.key;
 if(!key?.id||key.fromMe!==false||key.remoteJid!==ctx.chat||ctx.isCommand||ctx.isInternal||ctx.aiToolCall===true)return null;
 const jid=normalizeJid(ctx.sender);
 if(!jid||[ctx.sock?.user?.id,ctx.sock?.user?.lid,ctx.sock?.user?.jid].map(normalizeJid).includes(jid))return null;
 if(ctx.isGroup===true){
  if(!/^\d+(?:-\d+)?@g\.us$/.test(ctx.chat)||normalizeJid(key.participant)!==jid)return null;
 }else if(ctx.isGroup!==false||normalizeJid(ctx.chat)!==jid)return null;
 return jid;
}
function mentionTarget(ctx){
 const jid=senderIdentity(ctx);
 // Do not convert LIDs or alternate IDs into phone numbers or reveal a
 // number obtained from a contact database. Only the actual incoming PN.
 return ctx?.isGroup===true&&/^\d{5,15}@s\.whatsapp\.net$/.test(jid||"")?jid:null;
}
function displayName(ctx){
 const raw=ctx?.message?.pushName;
 if(typeof raw!=="string"||raw.length>80||/[\p{C}@]/u.test(raw))return "";
 const first=raw.normalize("NFC").trim().split(/\s+/u)[0]||"";
 return /^[\p{L}][\p{L}\p{M}'’-]{1,23}$/u.test(first)?first:"";
}
function createPersonalizer({now=Date.now,random=Math.random,enabled=()=>process.env.BOT_AI_PERSONALIZED_REPLY!=="false"}={}){
 const recent=new Map();
 return (ctx,text)=>{
  const plain={text};
  if(typeof text!=="string"||!text.trim()||text.length>3960||/^\s*(?:[-*#>\x60]|\d+[.)])|[@\x60]|https?:\/\/|www\./iu.test(text))return plain;
  if(!enabled()||!senderIdentity(ctx))return plain;
  // A greeting directed to another participant should not be prefixed with
  // the human sender's name.
  if(/\bmeta ai\b/i.test(String(ctx.text||""))&&/\b(?:apresent|conhe[cç])\p{L}*/iu.test(String(ctx.text||"")))return plain;
  let key;try{key=scopeFor(ctx).key;}catch{return plain;}
  const t=now();
  for(const [k,at] of recent)if(t-at>=COOLDOWN)recent.delete(k);
  if(recent.has(key)||random()>=PROBABILITY)return plain;
  const name=displayName(ctx);
  const target=mentionTarget(ctx);
  // Avoid double vocatives even when the model placed the name later in
  // the response. Compare whole normalized words, not arbitrary substrings.
  const norm=value=>value.normalize("NFKD").replace(/\p{M}/gu,"").toLocaleLowerCase("pt-BR");
  const namePattern=name?new RegExp("(^|[^\\p{L}\\p{N}])"+norm(name)+"($|[^\\p{L}\\p{N}])","u"):null;
  if(namePattern?.test(norm(text)))return plain;
  // Very short reactions and self-contained greetings do not need a vocative.
  if(/^(?:kkk+|haha(?:ha)*|rsrs+|oi|ola|opa|salve|valeu|obrigad[oa]|bom dia|boa tarde|boa noite|sim|nao|ok|beleza)[!?.]*$/u.test(norm(text.trim())))return plain;
  let payload;
  if(target&&(!name||random()<0.4))payload={text:"@"+target.split("@")[0]+", "+text,mentions:[target]};
  else if(name)payload={text:name+", "+text};
  else return plain;
  while(recent.size>=MAX_SCOPES)recent.delete(recent.keys().next().value);
  recent.set(key,t);
  return payload;
 };
}
module.exports={createPersonalizer,personalize:createPersonalizer(),mentionTarget,displayName,COOLDOWN};
