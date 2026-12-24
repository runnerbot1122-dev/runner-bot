"use strict";
const {allowed}=require("../../utils/aiDeveloperInspector");
const {VIEWS,query,formatReport}=require("../../utils/aiGitHubClient");
module.exports={name:"devgithub",description:"Consulta GitHub no privado do dono",async execute(ctx){
    if(!allowed(ctx)){await ctx.reply("Disponível somente no privado do dono.");return {ok:false};}
    const view=ctx.args?.[0];
    if(ctx.args?.length!==1||!Object.hasOwn(VIEWS,view)){await ctx.reply("Use "+ctx.prefix+"devgithub repo|branches|commits|ci");return {ok:false};}
    let result;
    try{result=await query(ctx,view);}catch(e){await ctx.reply(e.code==="not_configured"?"Integração GitHub ainda não configurada.":"Consulta GitHub indisponível.");return {ok:false};}
    const {reportTable,sendTable}=require("../../utils/aiRichMessages");
    await sendTable(ctx,reportTable("GitHub — "+result.view,result.lines.length?result.lines:["Nenhum resultado."]));return {ok:true};
}};
