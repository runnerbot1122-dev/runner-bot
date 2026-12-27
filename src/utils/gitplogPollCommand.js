"use strict";
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {resolvePollAsset,listPollAssets}=require("./gitplogPollAssets");
const {fetchRemotePollAsset}=require("./gitplogPollRemoteAssets");
const {isAdvancedPollCommand,parseAdvancedPollCommand,prepareParsedImagePoll}=require("./gitplogPollInput");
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
  const scope={chat:ctx.chat,sender:ctx.sender,id:ctx.message.key.id,session:ctx.sessionId};
  const current=()=>authorize(ctx)&&!ctx.isInternal&&ctx.aiToolCall!==true&&ctx.message?.key?.fromMe===false&&ctx.message.key.remoteJid===scope.chat&&ctx.chat===scope.chat&&ctx.sender===scope.sender&&ctx.message.key.id===scope.id&&ctx.sessionId===scope.session;
  const prepared=await prepareParsedImagePoll(parsed,{now,resolveAsset,resolveRemote,current});
  if(!authorize(ctx)||ctx.isInternal||ctx.aiToolCall===true||ctx.message?.key?.fromMe!==false||ctx.message.key.remoteJid!==ctx.chat)return "❌ Prévia indisponível.";
  const count=prepared.poll.values.filter(v=>typeof v==="object").length;
  const remoteCount=parsed.values.filter(v=>v?.imageUrl).length;
  return formatPreview(parsed).replace("imagens não resolvidas",(count-remoteCount)+" imagem(ns) local(is) verificadas e "+remoteCount+" externa(s) verificadas por assinatura e tamanho");
 }catch{return "❌ Imagem local/remota indisponível ou inválida. Use JPEG/PNG público HTTPS até 2 MB; consulte enquete avancada imagens. Nenhuma enquete enviada.";}
}

// The command continues to preview when no approved candidate is bound.
// A failed or uncertain submission must never fall back to a second send.
async function handleAdvancedPoll(ctx,text,{registry=require("./gitplogPublicPoll").registry,preview=previewLocalPoll,now=Date.now}={}){
 if(/^\s*(?:avancada|avançada|advanced)\s+(?:imagens|images)\s*$/i.test(text)||!registry.commandAvailable(ctx))return {text:await preview(ctx,text,{now})};
 let submit;
 try{submit=await registry.prepareCommand(ctx,text,{now});}
 catch{return {text:"❌ Enquete avançada indisponível ou inválida. Nenhuma enquete enviada."};}
 try{return {status:"submitted_unverified",result:await submit()};}
 catch{return {text:"⚠️ Não consegui confirmar o envio da enquete. Confira a conversa antes de repetir.",status:"submission_uncertain"};}
}

// The ordinary command must not bypass provider selection or the command
// approval gate. Return null only for the existing official SDK path.
async function handleBasicPoll(ctx,input,{registry=require("./gitplogPublicPoll").registry,env=process.env,now=Date.now}={}){
 const provider=require("./gitplogPollRouting").providerFor(ctx,{registry,env});
 if(provider==="baileys")return null;
 if(provider!=="gitplog"||!registry.commandAvailable(ctx))return {text:"❌ Enquetes Gitplog ainda indisponíveis nesta sessão."};
 let submit;
 try{
  const poll=require("./aiAdvancedPolls").validateAdvancedPoll(input,{now});
  submit=await registry.prepare(ctx,poll,{now});
  if(!registry.commandAvailable(ctx))throw Error("gitplog_command_unavailable");
 }catch{return {text:"❌ Enquete Gitplog inválida ou indisponível. Nenhuma enquete enviada."};}
 try{return {status:"submitted_unverified",result:await submit()};}
 catch{return {status:"submission_uncertain",text:"⚠️ Não consegui confirmar o envio da enquete. Confira a conversa antes de repetir."};}
}
module.exports={isAdvancedPollCommand,parseAdvancedPollCommand,formatPreview,previewAdvancedPoll,previewLocalPoll,handleAdvancedPoll,handleBasicPoll};
