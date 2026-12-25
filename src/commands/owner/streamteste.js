"use strict";
const {runProgressivePilot}=require("../../utils/progressiveTextPilot");
module.exports={
 name:"streamteste",
 description:"Testa edição progressiva de uma mensagem de texto (dono)",
 async execute(ctx){
  if(ctx.args?.length){await ctx.reply("Uso: "+ctx.prefix+"streamteste");return {ok:false};}
  const result=await runProgressivePilot(ctx);
  if(!result.ok&&["forbidden","busy"].includes(result.code)){
   await ctx.reply(result.code==="busy"?"Já existe um teste em andamento.":"Teste disponível somente para o dono em uma conversa verificada.");
  }
  return result;
 }
};
