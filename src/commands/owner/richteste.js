"use strict";
const {runRichPilot}=require("../../utils/aiRichNativePilot");
const {runV2,runClassic3,matrix,fixture}=require("../../utils/aiRichEngineV2");
const {allowedOwnerChat}=require("../../utils/aiOwnerChatAccess");
const {inspectQuoted,formatShape}=require("../../utils/aiRichShape");
const {getChannelContext,withChannel}=require("../../utils/responseChannelContext");
module.exports={name:"richteste",description:"Diagnóstico e piloto de tabela nativa AIRich (dono)",async execute(ctx){
 const send=text=>ctx.sock.sendMessage(ctx.chat,withChannel({text},getChannelContext()),{quoted:ctx.message});
 const mode=ctx.args?.[0]||"codec";
 if(ctx.args?.length>1||!["codec","enviar","semcanal","v2codec","v2enviar","v2semcanal","inspecionar","observar","investigar","parar","gitplog","classico3codec","classico3"].includes(mode)){await send("Uso: "+ctx.prefix+"richteste codec | enviar | semcanal | v2codec | v2enviar | v2semcanal | inspecionar | observar | investigar | parar | gitplog | classico3codec | classico3");return {ok:false};}
 if(mode==="gitplog"){
  const result=await require("../../utils/gitplogTablePilot").pilot.run(ctx);
  if(result.code==="forbidden"||result.code==="submission_uncertain"||result.status==="submitted_unverified")return result;
  await send(result.code==="pilot_used"?"O teste já foi solicitado nesta conexão.":"Piloto Gitplog indisponível nesta sessão.");
  return result;
 }
 // Never run historical native serializers against a candidate socket.
 if(!["observar","investigar","parar","inspecionar"].includes(mode)){
  const registry=require("../../utils/gitplogPublicPoll").registry;
  const provider=require("../../utils/gitplogPollRouting").providerFor(ctx,{registry});
  if(provider!=="baileys"){
   if(!allowedOwnerChat(ctx)||ctx.isInternal||ctx.aiToolCall===true)return {ok:false,code:"forbidden"};
   await send("Diagnóstico legado disponível apenas no Baileys. Use o adaptador Gitplog.");
   return {ok:false,code:"legacy_sdk_unavailable"};
  }
 }
 if(["observar","investigar","parar"].includes(mode)){
  const {observer,formatComparison}=require("../../utils/aiRichObserver");
  const result=mode==="observar"?observer.arm(ctx):mode==="parar"?observer.stop(ctx):observer.compare(ctx);
  if(result.status==="forbidden")return {ok:false,code:"forbidden"};
  await send(formatComparison(result).replace("com o comando investigar","com "+ctx.prefix+"richteste investigar"));
  return {ok:["armed","compared","stopped"].includes(result.status),status:result.status};
 }
 if(mode==="inspecionar"){
  if(!allowedOwnerChat(ctx)||ctx.isInternal||ctx.aiToolCall===true||!ctx.message?.key?.id)return {ok:false,code:"forbidden"};
  const result=inspectQuoted(ctx.message?.message);
  await send(formatShape(result));return {ok:result.status==="rich",status:result.status};
 }
 if(mode==="v2codec"){
  if(!allowedOwnerChat(ctx)||ctx.isInternal||ctx.aiToolCall===true||!ctx.message?.key?.id)return {ok:false,code:"forbidden"};
  const results=matrix(fixture(),{chat:ctx.chat,userJid:ctx.sock.user?.id,channel:getChannelContext()});
  await send("Runner Rich V2 — diagnóstico local\n"+results.map(r=>r.variant+": "+r.status+(r.bytes?" ("+r.bytes+" bytes)":"")).join("\n")+"\nRenderização: não verificada");return {ok:results.every(r=>r.status==="encoded"),results};
 }
 const result=mode==="classico3codec"?await runClassic3(ctx,"codec"):mode==="classico3"?await runClassic3(ctx,"semcanal"):mode.startsWith("v2")?await runV2(ctx,mode.slice(2)):await runRichPilot(ctx,mode);
 if(result.status==="submitted_unverified")return result;
 if(result.code==="submission_uncertain")return result;
 if(result.status==="encoded"){await send("AIRich — diagnóstico local\nCodec: aprovado\nSerialização: "+result.bytes+" bytes\nContexto do canal: "+(result.channel?"preservado":"não configurado")+"\nRenderização no WhatsApp: ainda não testada");return result;}
 await send("AIRich: "+({forbidden:"Teste restrito ao dono.",busy:"Teste em andamento.",codec_not_verified:"O formato não passou na validação local. Nenhuma tabela foi enviada.",relay_unavailable:"Transporte indisponível."}[result.code]||"Teste indisponível."));
 return result;
}};
