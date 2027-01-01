const replyNYX = require("../../utils/replyNYX");
const { findSticker, downloadSticker, readStickerInfo } = require("../../utils/stickerTools");
const { getSoundStickerKit } = require("../../utils/soundStickerKit");

module.exports = {
    name: ["stickerinfo", "figinfo"],
    description: "Mostra o nome e autor de uma figurinha",
    execute: async (ctx) => {
        try {
            const sticker = await findSticker(ctx.message);
            if (!sticker) {await replyNYX(ctx, "🏷️ Responda a uma figurinha com este comando.", "bot");return {ok:false};}
            try { await ctx.react("🏷️"); } catch (e) {}

            const buffer = await downloadSticker(ctx, sticker);
            const info = await readStickerInfo(buffer);
            const kit = await getSoundStickerKit();
            const clip = await kit.getStickerSound(sticker);
            const texto =
`╔═━✰『 ɪɴғᴏ ᴅᴀ ғɪɢᴜʀɪɴʜᴀ 』═━✰

║╎⊹ ࣪ ˖ 📦 ▸ ᴘᴀᴄᴏᴛᴇ: *${info.packname}*
║╎⊹ ࣪ ˖ ✍️ ▸ ᴀᴜᴛᴏʀ: *${info.author}*
║╎⊹ ࣪ ˖ 🔊 ▸ sᴏᴍ: *${clip ? `${clip.seconds}s` : "Não"}*

╚═━═━═━═━ ᴅᴇᴠ ᴇᴢ ━═━═━═━✰`;
            await replyNYX(ctx, texto, "bot");return {ok:true};
        } catch (error) {
            console.error("[STICKERINFO] Erro:", error.message);
            await replyNYX(ctx, "❌ Não consegui ler as informações dessa figurinha.", "bot");return {ok:false};
        }
    }
};
