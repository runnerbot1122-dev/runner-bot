"use strict";
const {allowed,inspect,formatReport,TARGETS}=require("../../utils/aiDeveloperInspector");
module.exports={
    name:"devinspect",
    description:"Inspeciona código revisado do bot em conversa privada do dono",
    async execute(ctx){
        if(!allowed(ctx)){await ctx.reply("❌ Inspeção disponível somente no privado do dono.");return {ok:false};}
        const target=ctx.args?.[0];
        if(ctx.args?.length!==1||!Object.hasOwn(TARGETS,target)){
            await ctx.reply("Arquivos disponíveis: "+Object.keys(TARGETS).join(", ")+". Use "+ctx.prefix+"devinspect ping.");
            return {ok:false};
        }
        let report;
        try{report=await inspect(ctx,target);}catch{
            await ctx.reply("❌ Não consegui inspecionar esse arquivo com segurança.");return {ok:false};
        }
        await ctx.reply(formatReport(report));
        return {ok:true};
    }
};
