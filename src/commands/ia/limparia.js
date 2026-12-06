const replyNYX = require("../../utils/replyNYX");
const { clearHistory } = require("../../utils/aiConversation");
module.exports = {
    name: "limparia",
    description: "Apaga o histórico temporário e persistente desta conversa",
    execute: async ctx => {
        try {
            clearHistory(ctx);
            return replyNYX(ctx,"✅ Histórico desta conversa apagado. Sua personalidade e preferência de memória continuam configuradas.","bot");
        } catch {
            return replyNYX(ctx,"❌ Não consegui apagar o histórico. Tente novamente.","bot");
        }
    }
};
