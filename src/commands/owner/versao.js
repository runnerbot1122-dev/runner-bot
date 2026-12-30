"use strict";
const {allowed}=require("../../utils/aiDeveloperInspector");
const {admin,formatVersion}=require("../../utils/altareAdmin");
module.exports={name:["versao","version"],description:"Mostra o commit instalado",async execute(ctx){
 if(!allowed(ctx)){await ctx.reply("Disponível somente no privado do dono.");return {ok:false};}
 if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+"versao sem argumentos.");return {ok:false};}
 try{await ctx.reply(formatVersion(await admin.version(ctx)));return {ok:true};}
 catch{await ctx.reply("Consulta indisponível.");return {ok:false};}
}};
