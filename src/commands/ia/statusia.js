const replyNYX = require("../../utils/replyNYX");
const { getMode, getHistoryInfo, TTL } = require("../../utils/aiConversation");

module.exports = {
    name: "statusia",
    description: "Mostra o status do modo contínuo e do histórico da IA",
    execute: async (ctx) => {
        const ativo = getMode(ctx);
        const historico = getHistoryInfo(ctx);
        if (!ativo) {
            return replyNYX(ctx, `⚪ *Modo IA:* desativado\n🧾 *Histórico:* ${historico.messages} mensagem(ns)\n💾 *Memória persistente:* ${historico.enabled ? "ativa" : "desativada"}\n\nUse ${ctx.prefix}modoia para ativar.`, "bot");
        }
        const restantes = Math.max(0, Math.ceil((ativo.expiresAt - Date.now()) / 60000));
        return replyNYX(ctx, `🟢 *Modo IA:* ativo\n🤖 *Provedor:* ${ativo.provider}\n🧾 *Histórico:* ${historico.messages} mensagem(ns)\n💾 *Memória persistente:* ${historico.enabled ? "ativa" : "desativada"}\n⏳ *Expira em:* aproximadamente ${restantes} minuto(s)\n♻️ *TTL configurado:* ${TTL / 60000} minutos`, "bot");
    }
};
