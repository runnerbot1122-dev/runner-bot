"use strict";
const {allowed}=require("../../utils/aiDeveloperInspector");
const {check,formatReport}=require("../../utils/aiLiveUpdate");
module.exports={name:"devupdate",description:"Consulta candidato de atualização sem modificar o bot",async execute(ctx){
    if(!allowed(ctx)){await ctx.reply("Disponível somente no privado do dono.");return {ok:false};}
    if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+"devupdate sem argumentos. Apenas consulta.");return {ok:false};}
    let result;
    try{result=await check(ctx);}catch(e){await ctx.reply(e.code==="not_configured"?"Integração GitHub não configurada.":e.code==="unknown_installed_version"?"Versão instalada não identificada.":"Consulta de atualização indisponível.");return {ok:false};}
    const {reportTable,sendTable}=require("../../utils/aiRichMessages");
    await sendTable(ctx,reportTable("Atualização — somente leitura",formatReport(result).split("\n").slice(1)));return {ok:true};
}};
