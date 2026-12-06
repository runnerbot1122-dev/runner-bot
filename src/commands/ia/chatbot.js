const { MODES, STICKERS, settings }=require("../../utils/aiChatbot");
module.exports={
    name:"chatbot",
    description:"Controla quem pode conversar automaticamente com o bot neste chat",
    execute:async ctx=>{
        const send=text=>ctx.reply(text);
        if(ctx.isOwner!==true)return send("❌ Apenas o dono pode configurar a conversa automática.");
        let action=String(ctx.args[0]||"status").toLowerCase();
        if(action==="mode")action=String(ctx.args[1]||"status").toLowerCase();
        try{
            if(MODES.includes(action)){
                settings.set(ctx,{mode:action});
                const descriptions={owner:"Somente o dono recebe respostas da IA; outros recebem figurinha ao chamar o bot.",tag:"Responde quando chamado pelo nome, mencionado ou citado.",all:"Responde a mensagens comuns de todos neste chat. Avise os participantes: textos enviados à IA passam pelos provedores configurados.",off:"Conversa automática desativada. Comandos prefixados permanecem disponíveis."};
                return send("✅ Modo "+action.toUpperCase()+" salvo neste chat. "+descriptions[action]);
            }
            if(action==="sticker"){
                const style=String(ctx.args[1]||"").toLowerCase();
                if(!STICKERS.includes(style))return send("Uso: "+ctx.prefix+"chatbot sticker deboche | silencio");
                settings.set(ctx,{sticker:style});return send("✅ Figurinha de resposta: "+style);
            }
            const current=settings.get(ctx);
            return send("🤖 Modo: "+current.mode.toUpperCase()+"\nFigurinha: "+current.sticker+"\n\n"+MODES.map(m=>ctx.prefix+"chatbot "+m).join("\n")+"\n"+ctx.prefix+"chatbot sticker deboche | silencio\nConfiguração individual por chat e sessão.");
        }catch{return send("❌ Não consegui acessar a configuração do chatbot.");}
    }
};
