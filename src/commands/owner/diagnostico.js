"use strict";
const {allowed}=require("../../utils/aiDeveloperInspector");
const {admin,formatDiagnostics}=require("../../utils/altareAdmin");
module.exports={name:["diagnostico","diagnostics","healthcheck"],description:"Diagnóstico local de execução",async execute(ctx){
 if(!allowed(ctx)){await ctx.reply("Disponível somente no privado do dono.");return {ok:false};}
 if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+"diagnostico sem argumentos.");return {ok:false};}
 try{await ctx.reply(formatDiagnostics(await admin.diagnostics(ctx)));return {ok:true};}
 catch{await ctx.reply("Consulta indisponível.");return {ok:false};}
}};
