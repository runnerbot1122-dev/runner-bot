"use strict";
const {allowedOwnerChat:allowed}=require("./aiOwnerChatAccess");
const {createClient}=require("./altareSupervisorProtocol");
const labels={update:"Atualização",rollback:"Rollback",restart:"Reinicialização"};
const errors={SUPERVISOR_UNAVAILABLE:"Launcher permanente ainda não está ativo.",SUPERVISOR_BUSY:"Já existe uma operação administrativa.",SUPERVISOR_TIMEOUT:"Launcher não respondeu à consulta.",RELEASE_PLAN_UNAVAILABLE:"Nenhuma revisão publicada para instalação.",RELEASE_BASE_NOT_APPROVED:"A revisão instalada não possui caminho de atualização aprovado.",NO_PREVIOUS_RELEASE:"Não existe revisão anterior disponível.",INVALID_TICKET:"Solicitação expirada; execute o comando novamente."};
function createCommand(name,action,{client=createClient(),isAltare=()=>process.env.RUNNER_HOST==="altare"}={}){
 return {name,description:action==="logs"?"Consulta eventos do gerenciador":labels[action]+" pelo launcher permanente",async execute(ctx){
  if(!allowed(ctx)||ctx.isInternal||ctx.aiToolCall===true){await ctx.reply("Comando exclusivo do dono do bot.");return {ok:false};}
  if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+name+" sem argumentos.");return {ok:false};}
  if(!isAltare()){await ctx.reply("Gerenciador disponível somente na Altare.");return {ok:false};}
  let prepared;
  try{prepared=await client.prepare(action);}
  catch(e){await ctx.reply(errors[e.code]||"Operação administrativa indisponível.");return {ok:false};}
  if(action==="logs"){
   const lines=Array.isArray(prepared.events)?prepared.events.slice(-20).filter(x=>typeof x.time==="string"&&/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(x.time)&&typeof x.event==="string"&&/^[a-z_]{1,40}$/.test(x.event)).map(x=>x.time+" — "+x.event):[];
   await ctx.reply("Eventos do gerenciador\n"+(lines.join("\n")||"Nenhum evento registrado."));return {ok:true};
  }
  // Deliver the acknowledgement before asking the parent to stop the child.
  await ctx.reply(labels[action]+" preparada. O launcher iniciará a operação; a conclusão será confirmada após a inicialização.");
  try{await client.commit(prepared.ticket);return {ok:true,accepted:true};}
  catch(e){await ctx.reply(errors[e.code]||"Não foi possível confirmar a solicitação ao launcher.");return {ok:false};}
 }};
}
module.exports={createCommand};
