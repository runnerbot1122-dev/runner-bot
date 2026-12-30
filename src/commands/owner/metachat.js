"use strict";
module.exports={name:"metachat",description:"Autoriza uma conversa breve com a Meta AI neste grupo",async execute(ctx){
 const text=require("../../utils/aiMetaConversation").control(ctx,String(ctx.args?.[0]||"status").toLowerCase());
 await ctx.reply(text);
}};
