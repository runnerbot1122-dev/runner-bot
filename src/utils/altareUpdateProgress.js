"use strict";
const {allowedOwnerChat:allowed}=require("./aiOwnerChatAccess");
const {createClient}=require("./altareSupervisorProtocol");
const STAGES=Object.freeze({checking:[0,"Consultando atualizações..."],prepared:[30,"Revisão conferida."],starting:[40,"Preparando instalação..."],installed:[70,"Arquivos atualizados."],validated:[90,"Validação concluída. Reconectando..."],ready:[100,"Concluído —\n♲ *Atualização aplicada*"]});
function clean(s,n){return typeof s==="string"?s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069*_`~]/g," ").trim().slice(0,n):"";}
function progressText(name,stage,result={}){
 const step=STAGES[stage];
 if(!step)throw Error("INVALID_PROGRESS_STAGE");
 const [percent,phase]=step;
 const count=Math.floor(percent/10);
 const bar="▓".repeat(count)+"░".repeat(10-count);
 let text="*"+(clean(name,40)||"Bot")+" • LIVE*\n\n["+bar+"] "+percent+"%\n"+phase;
 if(stage==="ready"){
  if(result.ready!==true||typeof result.revision!=="string"||! /^[a-f0-9]{40}$/.test(result.revision))throw Error("UPDATE_NOT_VERIFIED");
  text+="\nCommit: `"+result.revision.slice(0,12)+"`";
  const subject=clean(result.subject,240);
  if(subject)text+="\n\n"+subject;
 }
 return text;
}
function progressKey(key,chat){
 if(!key||key.fromMe!==true||key.remoteJid!==chat||!(typeof chat==="string"&&(/^[0-9]+@(s\.whatsapp\.net|lid)$/.test(chat)||/^\d+(?:-\d+)?@g\.us$/.test(chat)))||typeof key.id!=="string"||! /^[A-Za-z0-9_-]{1,128}$/.test(key.id))return null;
 return {remoteJid:chat,id:key.id,fromMe:true};
}
const errors={RELEASE_ALREADY_CURRENT:"Você já está na última revisão aprovada.",SUPERVISOR_UNAVAILABLE:"Launcher permanente ainda não está ativo.",SUPERVISOR_BUSY:"Já existe uma operação administrativa.",SUPERVISOR_TIMEOUT:"Consulta ao launcher expirou.",RELEASE_PLAN_UNAVAILABLE:"Nenhuma revisão aprovada disponível.",RELEASE_BASE_NOT_APPROVED:"A revisão atual não possui atualização aprovada.",INVALID_TICKET:"Solicitação expirada."};
function createUpdateCommand({client=createClient(),isAltare=()=>process.env.RUNNER_HOST==="altare",getName=()=>require("./botNameStore").getBotName(),isOwnerIdentity=jid=>require("./permissions").isOwner(jid)}={}){

 return {name:["atualizar","update","upgrade"],description:"Atualiza pelo launcher com progresso ao vivo",async execute(ctx){
  if(!allowed(ctx)||ctx.isInternal||ctx.aiToolCall===true){await ctx.reply("Comando exclusivo do dono do bot.");return {ok:false};}
  if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+"atualizar sem argumentos.");return {ok:false};}
  if(!isAltare()){await ctx.reply("Gerenciador disponível somente na Altare.");return {ok:false};}
  let actor;
  if(ctx.isGroup){
   const k=ctx.message.key;
   actor=[ctx.sender,k.participant,k.participantAlt].find(j=>typeof j==="string"&&/^\d+(?::\d+)?@(s\.whatsapp\.net|c\.us|lid)$/.test(j)&&isOwnerIdentity(j));
   if(!actor){await ctx.reply("Não foi possível verificar a identidade do dono.");return {ok:false};}
  }
  const name=getName();
  const send=payload=>ctx.sock.sendMessage(ctx.chat,payload);
  let key,stage="checking";
  try{
   const initial=await send({text:progressText(name,stage)});
   key=progressKey(initial?.key,ctx.chat);
   if(!key)throw Error("EDIT_KEY_UNVERIFIED");
  }catch{return {ok:false,code:"initial_progress_unavailable"};}
  try{
   const prepared=await client.prepare("update");
   stage="prepared";
   await send({text:progressText(name,stage),edit:key});
   stage="starting";
   await send({text:progressText(name,stage),edit:key});
   await client.commit(prepared.ticket,actor?{...key,actor}:key);
   return {ok:true,accepted:true};
  }catch(e){
   const message=progressText(name,stage)+"\n\n"+(errors[e.code]||"Solicitação interrompida; consulte o estado do gerenciador.");
   try{await send({text:message,edit:key});}catch{}
   return {ok:false};
  }
 }};
}
module.exports={progressText,progressKey,createUpdateCommand};
