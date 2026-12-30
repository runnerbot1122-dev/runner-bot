"use strict";
const {allowedOwnerChat:allowed}=require("./aiOwnerChatAccess");
const {installedCommit}=require("./altareAdmin");
const {readApprovedPlan}=require("../../scripts/altare-reviewed-release.cjs");
const {progressKey}=require("./altareUpdateProgress");
const SHA=/^[a-f0-9]{40}$/;
const cleanName=v=>typeof v==="string"?v.replace(/[\x00-\x1f\x7f*_~`]/g," ").trim().slice(0,40)||"Bot":"Bot";
function previewText(name,percent,phase){
 if(![0,30,70,100].includes(percent))throw Error("PREVIEW_STAGE_INVALID");
 return "*"+cleanName(name)+" • LIVE*\n\n["+"▓".repeat(percent/10)+"░".repeat(10-percent/10)+"] "+percent+"%\n"+phase;
}
function report(current,plan){
 if(!SHA.test(current||"")||!SHA.test(plan?.revision||""))throw Error("PREVIEW_REVISION_INVALID");
 if(current===plan.revision)return {status:"current",current,target:plan.revision,count:0};
 if(!Object.hasOwn(plan.from,current))return {status:"unsupported",current,target:plan.revision,count:0};
 return {status:"available",current,target:plan.revision,count:plan.from[current].length};
}
function resultText(r,prefix,supervised){
 const lines=["Instalada: `"+r.current.slice(0,12)+"`","Aprovada: `"+r.target.slice(0,12)+"`"];
 if(r.status==="current")lines.push("Você já está na revisão aprovada.");
 else if(r.status==="unsupported")lines.push("Não há um caminho aprovado a partir desta revisão.");
 else{
  lines.push("Arquivos previstos: "+r.count);
  lines.push(supervised?"Use "+prefix+"atualizar para instalar.":"Launcher permanente ainda não está ativo.");
 }
 return lines.join("\n");
}
function createPreviewCommand({revision=installedCommit,readPlan=readApprovedPlan,getName=()=>require("./botNameStore").getBotName(),supervised=()=>process.env.RUNNER_HOST==="altare"&&process.env.RUNNER_SUPERVISOR==="true"}={}){
 return {name:["checkupdate","checkup","veratualizacao"],description:"Consulta revisões aprovadas sem modificar o bot",async execute(ctx){
  if(!allowed(ctx)||ctx.isInternal||ctx.aiToolCall===true){await ctx.reply("Comando exclusivo do dono do bot.");return {ok:false};}
  if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+"checkupdate sem argumentos.");return {ok:false};}
  const name=getName(),send=payload=>ctx.sock.sendMessage(ctx.chat,payload);
  let key=null,last=0;
  try{
   const initial=await send({text:previewText(name,0,"Consultando revisão instalada...")});
   key=progressKey(initial?.key,ctx.chat);
   if(!key)return {ok:false,code:"edit_key_unverified"};
   const edit=async(p,phase)=>{await send({text:previewText(name,p,phase),edit:key});last=p;};
   const current=await revision();
   if(!SHA.test(current||""))throw Error("PREVIEW_REVISION_INVALID");
   await edit(30,"Consultando revisão aprovada...");
   const plan=await readPlan();
   await edit(70,"Comparando revisões...");
   const r=report(current,plan);
   await edit(100,"Consulta concluída.\n\n"+resultText(r,ctx.prefix,supervised()));
   return {ok:true,status:r.status};
  }catch(e){
   if(key){
    const phase=e?.code==="RELEASE_PLAN_UNAVAILABLE"?"Nenhuma revisão publicada disponível para consulta.":"Consulta indisponível; nenhuma atualização foi realizada.";
    try{await send({text:previewText(name,last,phase),edit:key});}catch{}
   }
   return {ok:false};
  }
 }};
}
module.exports={createPreviewCommand,previewText,report,resultText};
