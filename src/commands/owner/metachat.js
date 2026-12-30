"use strict";
module.exports={name:"metachat",description:"Autoriza uma conversa breve com a Meta AI neste grupo",async execute(ctx){
 const raw=String(ctx.args?.[0]||"status").trim().toLowerCase();
 const action=["on","1","ativar","ligar","enable"].includes(raw)?"on":["off","0","desativar","desligar","disable"].includes(raw)?"off":raw;
 const bridge=require("../../utils/aiMetaConversation");
 const text=action==="reply"&&ctx.args?.length===1?await bridge.replyQuoted(ctx):bridge.control(ctx,ctx.args?.length>1?"invalid":action);
 if(text)await ctx.reply(text);
}};
