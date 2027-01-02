"use strict";
const {allowed}=require("../../utils/aiDeveloperInspector");
const {VIEWS,snapshot,formatReport}=require("../../utils/aiHostingStatus");
module.exports={name:"devhost",description:"Diagnóstico local da hospedagem no privado do dono",async execute(ctx){
    if(!allowed(ctx)){await ctx.reply("Disponível somente no privado do dono.");return {ok:false};}
    const view=ctx.args?.[0];
    if(ctx.args?.length!==1||!Object.hasOwn(VIEWS,view)){await ctx.reply("Use "+ctx.prefix+"devhost status|resources|version");return {ok:false};}
    let result;
    try{result=snapshot(ctx,view);}catch{await ctx.reply("Diagnóstico indisponível.");return {ok:false};}
    const {reportTable,sendTable}=require("../../utils/aiRichMessages");
    await sendTable(ctx,reportTable("Hospedagem — diagnóstico local",result.lines));
    const evidence=result.evidence||{};
    const agentResult=view==="resources"?{kind:"rss_mib",value:Math.round(evidence.rssBytes/104857.6)/10}:view==="status"?{kind:"uptime_s",value:evidence.uptimeSeconds}:{kind:"node_version",value:evidence.nodeVersion};
    return {ok:true,agentResult};
}};
