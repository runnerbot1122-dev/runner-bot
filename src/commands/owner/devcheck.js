"use strict";
const {allowed,TARGETS}=require("../../utils/aiDeveloperInspector");
const {runCheck,formatCheck}=require("../../utils/aiTerminalSandbox");
module.exports={
    name:"devcheck",
    description:"Verifica sintaxe de código revisado no privado do dono",
    async execute(ctx){
        if(!allowed(ctx)){await ctx.reply("❌ Disponível somente no privado do dono.");return {ok:false};}
        const target=ctx.args?.[0];
        if(ctx.args?.length!==1||!Object.hasOwn(TARGETS,target)){await ctx.reply("Use "+ctx.prefix+"devcheck "+Object.keys(TARGETS).join("|"));return {ok:false};}
        let result;
        try{result=await runCheck(ctx,target);}catch{await ctx.reply("❌ Verificação indisponível no momento.");return {ok:false};}
        await ctx.reply(formatCheck(result));
        return {ok:result.status==="passed"};
    }
};
