const replyNYX = require("../../utils/replyNYX");
const { getHistoryInfo, setPersistentMemory, clearHistory } = require("../../utils/aiConversation");
module.exports = {
    name: "memoriaia",
    description: "Controla o armazenamento opcional do histórico de IA no privado",
    execute: async ctx => {
        const action=String(ctx.args[0]||"status").toLowerCase();
        const send=text=>replyNYX(ctx,text,"bot");
        if(!/@(s\.whatsapp\.net|lid)$/.test(ctx.chat||""))return send("A memória persistente está disponível apenas no privado. No grupo, o contexto é temporário.");
        try {
            if(action==="on"){
                setPersistentMemory(ctx,true);
                return send("✅ Memória ativada. Até 12 mensagens de conversa com a IA serão salvas no servidor por até 24h de uso do contexto, inclusive após reinícios. Não envie senhas ou dados sensíveis. As mensagens são enviadas ao provedor de IA configurado, inclusive fallbacks. Use "+ctx.prefix+"memoriaia off para desativar e apagar.");
            }
            if(action==="off"){
                setPersistentMemory(ctx,false);
                return send("✅ Memória persistente desativada e histórico local desta conversa apagado.");
            }
            if(action==="limpar"){
                clearHistory(ctx);
                return send("✅ Histórico local desta conversa apagado.");
            }
            const info=getHistoryInfo(ctx);
            return send("💾 Memória persistente: "+(info.enabled?"ativa":"desativada")+"\nMensagens no contexto: "+info.messages+"\n"+ctx.prefix+"memoriaia on — permite armazenamento local opcional\n"+ctx.prefix+"memoriaia off — desativa e apaga\n"+ctx.prefix+"memoriaia limpar — apaga o histórico local");
        }catch{return send("❌ Não consegui acessar ou alterar sua memória.");}
    }
};
