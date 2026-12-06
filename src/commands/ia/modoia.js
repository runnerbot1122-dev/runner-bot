const replyNYX = require("../../utils/replyNYX");
const { getMode, setMode, clearMode, clearHistory } = require("../../utils/aiConversation");
const { STYLES, normalizeStyle, store } = require("../../utils/aiPersonality");

module.exports = {
    name: "modoia",
    description: "Personaliza a IA e controla a conversa contínua",
    execute: async (ctx) => {
        const action = String(ctx.args[0] || "on").trim().toLowerCase();
        const send = text => replyNYX(ctx, text, "bot");
        const style = normalizeStyle(action);
        try {
            if (style) {
                store.set(ctx.chat, ctx.sender, style);
                clearHistory(ctx.chat, ctx.sender);
                return send("✅ Personalidade definida como *" + style + "*. Preferência individual salva. O modo contínuo não foi alterado.");
            }
            if (["off", "desligar", "desativar", "0"].includes(action)) {
                clearMode(ctx.chat, ctx.sender);
                return send("✅ Modo IA contínuo desativado. As mensagens normais não serão enviadas para a IA.");
            }
            if (["status", "info"].includes(action)) {
                const active = getMode(ctx.chat, ctx.sender);
                const selected = store.get(ctx.chat, ctx.sender);
                return send("🧠 Personalidade: *" + selected + "*\n" +
                    (active ? "🟢 Modo contínuo ativo com *" + active.provider + "*." : "⚪ Modo contínuo desativado.") +
                    "\nUse " + ctx.prefix + "modoia lista para ver os modos.");
            }
            if (["on", "ligar", "ativar", "1", "gemini", "groq", "claude"].includes(action)) {
                const provider = ["gemini", "groq", "claude"].includes(action) ? action : "gemini";
                const selected = store.get(ctx.chat, ctx.sender);
                setMode(ctx.chat, ctx.sender, provider);
                return send("✅ Modo IA contínuo ativado com *" + provider + "*.\nPersonalidade: *" + selected + "*.\nAgora envie mensagens normais sem prefixo.\nUse " + ctx.prefix + "modoia off para desativar.");
            }
            return send("🧠 *PERSONALIDADES*\n" + Object.keys(STYLES).map(s => "• " + ctx.prefix + "modoia " + s).join("\n") +
                "\n\n" + ctx.prefix + "modoia on — ativar conversa contínua\n" + ctx.prefix + "modoia off — desativar\n" + ctx.prefix + "modoia status — consultar configuração");
        } catch {
            return send("❌ Não foi possível acessar ou salvar a configuração da IA.");
        }
    }
};
