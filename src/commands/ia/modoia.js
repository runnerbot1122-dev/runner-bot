const replyNYX = require("../../utils/replyNYX");
const { getMode, setMode, clearMode } = require("../../utils/aiConversation");
const { STYLES, normalizeStyle, store } = require("../../utils/aiPersonality");
const { settings } = require("../../utils/aiChatbot");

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
                return send("✅ Personalidade definida como *" + style + "*. Preferência individual salva. O modo contínuo não foi alterado.");
            }
            if (["off", "desligar", "desativar", "0"].includes(action)) {
                clearMode(ctx);
                return send("✅ Preferência de conversa contínua desativada. O modo chatbot deste chat continua valendo.");
            }
            if (["status", "info"].includes(action)) {
                const active = getMode(ctx);
                const selected = store.get(ctx.chat, ctx.sender);
                return send("🧠 Personalidade: *" + selected + "*\n" +
                    (active ? "🟢 Modo contínuo ativo com *" + active.provider + "*." : "⚪ Modo contínuo desativado.") +
                    "\nUse " + ctx.prefix + "modoia lista para ver os modos.");
            }
            if ((["on", "ligar", "ativar", "1", "gemini", "groq", "claude", "openrouter", "nvidia"].includes(action) || action === "auto")) {
                const policy = settings.get(ctx).mode;
                if (policy === "off" || (policy === "owner" && ctx.isOwner !== true)) return send("A conversa automática está restrita pelo dono neste chat. Você ainda pode personalizar a IA e usar os comandos prefixados permitidos.");
                const provider = ["gemini", "groq", "claude", "openrouter", "nvidia"].includes(action) ? action : "auto";
                const selected = store.get(ctx.chat, ctx.sender);
                setMode(ctx, provider);
                return send("✅ Modo IA contínuo ativado com *" + provider + "*.\nPersonalidade: *" + selected + "*.\nA conversa sem prefixo respeita o modo chatbot deste chat.\nUse " + ctx.prefix + "modoia off para desativar.");
            }
            return send("🧠 *PERSONALIDADES*\n" + Object.keys(STYLES).map(s => "• " + ctx.prefix + "modoia " + s).join("\n") +
                "\n\nProvedores: auto, gemini, openrouter, nvidia, groq, claude\n" + ctx.prefix + "modoia on — ativar conversa contínua\n" + ctx.prefix + "modoia off — desativar\n" + ctx.prefix + "modoia status — consultar configuração");
        } catch {
            return send("❌ Não foi possível acessar ou salvar a configuração da IA.");
        }
    }
};
