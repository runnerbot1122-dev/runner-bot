"use strict";
// Independent, short-lived rich presentation state. No provider calls or tool execution.
const {scopeFor}=require("./aiMemory");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const TTL=5*60*1000,MAX_SCOPES=200;
function eligible(ctx){
 const m=ctx?.message?.message;
 const direct=m?.conversation||m?.extendedTextMessage?.text;
 return ctx?.naturalOwnerVerified===true&&allowedOwnerChat(ctx)&&!ctx.isCommand&&!ctx.isInternal&&
 typeof direct==="string"&&typeof ctx.text==="string"&&direct.trim()===ctx.text.trim()&&!m.extendedTextMessage?.contextInfo?.quotedMessage;
}
function requestedFormat(text){
 if(typeof text!=="string"||text.length>180)return null;
 const s=text.trim().normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
 const match=/^(?:agora\s+)?(?:transforme|converta|mostre|exiba|mande)\s+(?:as\s+)?(?:mesmas\s+)?(?:opcoes|alternativas|escolhas)\s+(?:em|com)\s+(lista interativa|botoes|texto)[?!.]*$/u.exec(s);
 return match?({"lista interativa":"list",botoes:"quick",texto:"text"})[match[1]]:null;
}
function createRichContinuity({now=Date.now,getSettings=ctx=>require("./aiChatbot").settings.get(ctx),deliver=(ctx,plan)=>require("./aiRichMenu").richMenu.presentPlan(ctx,plan)}={}){
 const records=new Map(),active=new Map();
 function key(ctx){return scopeFor(ctx).key;}
 function prune(){for(const [k,r] of records)if(r.expires<=now())records.delete(k);}
 function allowed(ctx){return eligible(ctx)&&getSettings(ctx)?.mode!=="off";}
 function begin(ctx){
  if(!allowed(ctx))return null;
  prune();const k=key(ctx);
  if(active.has(k)||active.size>=100)return null;
  const token={key:k};active.set(k,token);return token;
 }
 function remember(ctx,plan,token){
  if(!token||active.get(token.key)!==token||!allowed(ctx)||key(ctx)!==token.key)return false;
  const p=require("./aiRichResponse").parsePlan(JSON.stringify(plan));
  if(!p||!["quick","list"].includes(p.format))return false;
  prune();if(!records.has(token.key)&&records.size>=MAX_SCOPES)records.delete(records.keys().next().value);
  records.set(token.key,{plan:p,expires:now()+TTL});return true;
 }
 function end(token){if(token&&active.get(token.key)===token)active.delete(token.key);}
 function clear(ctx){try{const k=key(ctx);records.delete(k);active.delete(k);}catch{}}
 async function reformat(ctx){
  const format=requestedFormat(ctx?.text);
  if(!format||!allowed(ctx))return false;
  const {parsePlan,fallbackText}=require("./aiRichResponse");
  prune();const k=key(ctx),record=records.get(k);
  const send=text=>ctx.sock.sendMessage(ctx.chat,{text},{quoted:ctx.message});
  if(!record){await send("Não tenho opções recentes nesta conversa. Peça uma nova lista de opções.");return true;}
  if(active.has(k)){await send("Já existe uma resposta interativa em andamento.");return true;}
  const token=begin(ctx);if(!token)return false;
  try{
   if(format==="text"){await send(fallbackText(record.plan));return true;}
   if(format==="quick"&&record.plan.options.length>3){await send("Os botões aceitam até três opções. A lista anterior tem "+record.plan.options.length+". Posso manter todas em lista interativa ou em texto.");return true;}
   const plan=parsePlan(JSON.stringify({...record.plan,format}));
   if(!plan)return false;
   if(!await deliver(ctx,plan))await send(fallbackText(plan));
   // Do not extend the original expiry or silently truncate an option.
   return true;
  }finally{end(token);}
 }
 return {begin,remember,end,clear,reformat};
}
module.exports={requestedFormat,createRichContinuity,richContinuity:createRichContinuity(),TTL};
