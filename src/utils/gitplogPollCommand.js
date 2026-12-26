"use strict";
// Independent, read-only interface for experimental advanced polls.
// Parsing and preview perform no network, asset resolution, or socket send.
const {validateAdvancedPoll}=require("./aiAdvancedPolls");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {prepareImagePoll}=require("./gitplogPollImages");
const {resolvePollAsset,listPollAssets}=require("./gitplogPollAssets");
const {normalizeRemoteImageUrl,fetchRemotePollAsset}=require("./gitplogPollRemoteAssets");
const MODE=/^(?:avancada|avançada|advanced)(?=\s|$)/i;
function isAdvancedPollCommand(text){return typeof text==="string"&&(MODE.test(text.trim())||/\|/.test(text)&&(/::/.test(text)||/\s--[a-z]/i.test(text)));}
function expiration(value,now){
 const m=/^([1-9]\d{0,3})(m|h|d)$/i.exec(value);
 const time=m?now()+Number(m[1])*({m:60000,h:3600000,d:86400000}[m[2].toLowerCase()]):Date.parse(value);
 if(!m&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))throw Error("invalid_poll_expiry");
 if(!Number.isFinite(time))throw Error("invalid_poll_expiry");
 const iso=new Date(time).toISOString();
 if(!m&&iso!==(value.includes(".")?value:value.slice(0,-1)+".000Z"))throw Error("invalid_poll_expiry");
 return iso;
}
function parseAdvancedPollCommand(text,{now=Date.now}={}){
 if(!isAdvancedPollCommand(text)||Buffer.byteLength(text)>4096||/[\u0000-\u001f\u007f]/.test(text))throw Error("invalid_poll_command");
 let body=text.trim().replace(MODE,"").trim();
 const fields=body.split("|");
 if(fields.length<3)throw Error("invalid_poll");
 const last=fields.pop().trim();
 const cut=last.search(/\s--/);
 fields.push(cut<0?last:last.slice(0,cut).trim());
 const tokens=cut<0?[]:last.slice(cut).trim().split(/\s+/);
 const flags={};
 const put=(k,v)=>{if(Object.hasOwn(flags,k))throw Error("duplicate_poll_flag");flags[k]=v;};
 let multi=false;
 if(/^multi\s+/i.test(fields[0])){multi=true;fields[0]=fields[0].replace(/^multi\s+/i,"");}
 for(let i=0;i<tokens.length;i++){
  const [flag,...rest]=tokens[i].split("=");
  const inline=rest.length?rest.join("="):undefined;
  const parameter=()=>{const v=inline===undefined?tokens[++i]:inline;if(!v||v.startsWith("--"))throw Error("invalid_poll_flag");return v;};
  const bool=()=>{if(inline===undefined)return true;if(inline==="true")return true;if(inline==="false")return false;throw Error("invalid_poll_flag");};
  switch(flag){
   case "--end":put("endDate",expiration(parameter(),now));break;
   case "--select":{const n=parameter();if(!/^(?:0|[1-8])$/.test(n))throw Error("invalid_poll_flag");put("selectableCount",Number(n));break;}
   case "--hide-voter":put("hideVoter",bool());break;
   case "--show-voter":if(inline!==undefined)throw Error("invalid_poll_flag");put("hideVoter",false);break;
   case "--can-add-option":put("canAddOption",bool());break;
   case "--no-add-option":if(inline!==undefined)throw Error("invalid_poll_flag");put("canAddOption",false);break;
   case "--multi":if(inline!==undefined||multi)throw Error("duplicate_poll_flag");multi=true;break;
   default:throw Error("invalid_poll_flag");
  }
 }
 if(multi&&Object.hasOwn(flags,"selectableCount"))throw Error("duplicate_poll_flag");
 const name=fields.shift().trim();
 if(fields.some(x=>!x.trim())||/\s--|::/.test(name)||fields.some(x=>/\s--/.test(x)))throw Error("invalid_poll");
 const values=fields.map(raw=>{
  const v=raw.trim();
  if(!v.includes("::"))return v;
  const m=/^(.+?)\s*::\s*asset:([A-Za-z0-9_-]{1,64})$/.exec(v);
  if(m)return {name:m[1].trim(),imageId:m[2]};
  const remote=/^(.+?)\s*::\s*(https:\/\/\S+)$/i.exec(v);
  if(!remote)throw Error("invalid_poll_image_option");
  return {name:remote[1].trim(),imageUrl:normalizeRemoteImageUrl(remote[2]).toString()};
 });
 const result=validateAdvancedPoll({name,values:values.map(v=>typeof v==="string"?v:v.name),selectableCount:multi?0:1,...flags},{now});
 return {...result,values:values.map((v,i)=>typeof v==="string"?result.values[i]:{name:result.values[i],...(v.imageId?{imageId:v.imageId}:{imageUrl:v.imageUrl})})};
}
function formatPreview(p){
 const lines=["📊 *PRÉVIA — ENQUETE AVANÇADA*",p.name,...p.values.map((v,i)=> (i+1)+". "+(typeof v==="string"?v:v.name+" [imagem: "+(v.imageId||new URL(v.imageUrl).hostname)+"]")),"Seleção: "+(p.selectableCount===0?"múltipla, sem limite":p.selectableCount)];
 if(Object.hasOwn(p,"endDate"))lines.push("Encerramento (UTC): "+p.endDate);
 if(Object.hasOwn(p,"hideVoter"))lines.push("Ocultar votantes: "+(p.hideVoter?"sim":"não"));
 if(Object.hasOwn(p,"canAddOption"))lines.push("Adicionar opções: "+(p.canAddOption?"sim":"não"));
 lines.push("Prévia experimental. Nenhuma enquete enviada; imagens não resolvidas e entrega ainda não homologada.");
 return lines.join("\n");
}
function previewAdvancedPoll(ctx,text,{authorize=allowedOwnerChat,now=Date.now}={}){
 if(!authorize(ctx)||ctx.isInternal||ctx.aiToolCall===true||ctx.message?.key?.fromMe!==false||ctx.message.key.remoteJid!==ctx.chat)return "❌ Prévia avançada disponível apenas para o dono autorizado.";
 try{return formatPreview(parseAdvancedPollCommand(text,{now}));}
 catch{return "❌ Enquete avançada inválida. Use 2–8 opções, --select 0–8, --end 1h (até 7 dias), --hide-voter ou --show-voter, --can-add-option ou --no-add-option. Imagens: Nome :: asset:identificador ou Nome :: https://site.com/imagem.jpg. Não repita configurações.";}
}
async function previewLocalPoll(ctx,text,{authorize=allowedOwnerChat,now=Date.now,resolveAsset=resolvePollAsset,resolveRemote=fetchRemotePollAsset}={}){
 if(!authorize(ctx)||ctx.isInternal||ctx.aiToolCall===true||ctx.message?.key?.fromMe!==false||ctx.message.key.remoteJid!==ctx.chat)return "❌ Prévia avançada disponível apenas para o dono autorizado.";
 if(/^\s*(?:avancada|avançada|advanced)\s+(?:imagens|images)\s*$/i.test(text))return "📷 Imagens locais disponíveis:\n"+listPollAssets().map(id=>"• asset:"+id).join("\n")+"\nUse Nome :: asset:identificador ou Nome :: URL HTTPS (inclusive links do gerarlink). Somente prévia, sem envio.";
 let parsed;
 try{parsed=parseAdvancedPollCommand(text,{now});}catch{return previewAdvancedPoll(ctx,text,{authorize,now});}
 if(!parsed.values.some(v=>typeof v==="object"))return formatPreview(parsed);
 try{
  const refs=new Map();
  const scope={chat:ctx.chat,sender:ctx.sender,id:ctx.message.key.id,session:ctx.sessionId};
  const current=()=>authorize(ctx)&&!ctx.isInternal&&ctx.aiToolCall!==true&&ctx.message?.key?.fromMe===false&&ctx.message.key.remoteJid===scope.chat&&ctx.chat===scope.chat&&ctx.sender===scope.sender&&ctx.message.key.id===scope.id&&ctx.sessionId===scope.session;
  const deadline=Date.now()+15000;
  const normalized={...parsed,values:parsed.values.map((v,i)=>{
   if(typeof v==="string")return v;
   const id="image_"+i;refs.set(id,v);return {name:v.name,imageId:id};
  })};
  const prepared=await prepareImagePoll(normalized,{now,resolveAsset:async id=>{
   if(!current()||Date.now()>=deadline)throw Error("poll_asset_unavailable");
   const ref=refs.get(id);
   if(ref?.imageUrl)return resolveRemote(ref.imageUrl,{timeoutMs:Math.max(1,deadline-Date.now())});
   if(!listPollAssets().includes(ref?.imageId))throw Error("poll_asset_unavailable");
   return resolveAsset(ref.imageId);
  }});
  if(!current())throw Error("poll_asset_unavailable");
  if(!authorize(ctx)||ctx.isInternal||ctx.aiToolCall===true||ctx.message?.key?.fromMe!==false||ctx.message.key.remoteJid!==ctx.chat)return "❌ Prévia indisponível.";
  const count=prepared.poll.values.filter(v=>typeof v==="object").length;
  const remoteCount=parsed.values.filter(v=>v?.imageUrl).length;
  return formatPreview(parsed).replace("imagens não resolvidas",(count-remoteCount)+" imagem(ns) local(is) verificadas e "+remoteCount+" externa(s) verificadas por assinatura e tamanho");
 }catch{return "❌ Imagem local/remota indisponível ou inválida. Use JPEG/PNG público HTTPS até 2 MB; consulte enquete avancada imagens. Nenhuma enquete enviada.";}
}
module.exports={isAdvancedPollCommand,parseAdvancedPollCommand,formatPreview,previewAdvancedPoll,previewLocalPoll};
