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
function ownIds(ctx){
 return new Set([ctx.sock?.user?.id,ctx.sock?.user?.lid,ctx.sock?.user?.jid].map(jid).filter(Boolean));
}
function selfName(ctx){try{return String(require("./botNameStore").getBotName()||"Bot").replace(/[\p{C}@]/gu,"").trim().slice(0,40)||"Bot";}catch{return "Bot";}}
function trustedGroup(ctx){
 const k=ctx?.message?.key;
 return ctx?.isGroup===true&&/^\d+(?:-\d+)?@g\.us$/.test(ctx.chat||"")&&k?.remoteJid===ctx.chat&&k.fromMe===false&&!ctx.isInternal&&!ctx.isCommand&&!ctx.aiToolCall;
}
function ownMentionContext(ctx,name=selfName(ctx)){
 if(!trustedGroup(ctx))return "";
 const own=ownIds(ctx),info=require("./aiOrdinaryContext").contextNode(ctx.message.message);
 const ids=Array.isArray(info?.mentionedJid)?info.mentionedJid.map(jid).filter(x=>own.has(x)):[];
 if(!ids.length)return "";
 return "Identidade verificada no pedido atual: "+JSON.stringify([...new Set(ids.map(x=>"@"+x.split("@")[0]))])+" são menções a você, o bot "+JSON.stringify(name)+". Não são o usuário nem terceiros. Interprete essas referências como você mesmo e responda em primeira pessoa, sem repetir os identificadores.";
}
// Identity is a verified local fact, not a generative task.
function selfIdentityAnswer(ctx,name=selfName(ctx)){
 if(!trustedGroup(ctx))return "";
 const message=ctx.message.message,info=require("./aiOrdinaryContext").contextNode(message,{textOnly:true});
 const raw=message?.extendedTextMessage?.text;
 if(typeof raw!=="string"||raw.length>240||!Array.isArray(info?.mentionedJid))return "";
 const ids=[...new Set(info.mentionedJid.map(jid))],own=ownIds(ctx);
 if(ids.length!==1||!ids[0]||!own.has(ids[0]))return "";
 const token="@"+ids[0].split("@")[0];
 if(!raw.includes(token))return "";
 const s=raw.replace(token,"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/^[,: ]+|[?!., ]+$/g,"").replace(/\s+/g," ");
 if(!["voce sabe quem e esse contato","vc sabe quem e esse contato","quem e esse contato","quem e esse","quem e esse aqui","quem e voce","quem e vc","esse contato e voce","esse contato e vc","e voce","e vc","sabe quem e esse contato"].includes(s))return "";
 const safe=String(name||"").replace(/[\p{C}@]/gu,"").trim().slice(0,40);
 return safe?"Sou eu mesmo, o "+safe+". Esse é o meu contato aqui no WhatsApp.":"";
}
function buildPayload(ctx,payload){
 let text=payload.text;
 if(typeof text!=="string"||!/@\d{5,}/.test(text))return {text};
 const k=ctx?.message?.key;
 const trusted=trustedGroup(ctx);
 const own=ownIds(ctx);
 const targets=new Map(),ambiguous=new Set();
 function add(raw){
  const id=jid(raw);if(!id)return;
  const n=id.split("@")[0];
  if(targets.has(n)&&targets.get(n)!==id)ambiguous.add(n);
  else targets.set(n,id);
 }
 if(trusted){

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
  if(trusted&&[...own].some(x=>x.split("@")[0]===n&&(!domain||jid(n+"@"+domain)===x)))return selfName(ctx);
  if(!trusted||!id||ambiguous.has(n)||(domain&&jid(n+"@"+domain)!==id)||(!used.has(id)&&used.size>=5))return n===META.split("@")[0]?"Meta AI":"essa pessoa";
  used.add(id);return "@"+n;
 });
 return used.size?{text,mentions:[...used]}:{text};
}
module.exports={buildPayload,ownMentionContext,selfIdentityAnswer};
