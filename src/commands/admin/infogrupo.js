const { getBotEmoji } = require("../../utils/botEmoji");
const { getBotName } = require("../../utils/botNameStore");
const fonteNYX = require("../../utils/fonteNYX");
const { requireAdmin } = require("../../utils/checkPermission");

module.exports = {
    name: ["infogrupo", "grupo", "grupoinfo", "infogp"],
    description: "Informações do grupo",

    execute: async (ctx) => {
        requireAdmin(ctx);

        if (!ctx.isGroup) {
            return ctx.reply("❌ Apenas grupos.");
        }

        let metadata;

        try {
            metadata = await ctx.sock.groupMetadata(ctx.chat);
        } catch (e) {
            console.log("Erro obtendo informações do grupo:", e.message);
            await ctx.reply("❌ Não consegui obter as informações desse grupo.");
            return {ok:false};
        }

        if(!Array.isArray(metadata?.participants)){await ctx.reply("Não consegui confirmar os membros do grupo.");return {ok:false,reason:"invalid_response"};}
        const admins = metadata.participants.filter(
            membro => membro.admin
        ).length;

        if(ctx.aiToolCall===true){
            const members=metadata.participants.length;
            const mode=metadata.announce===true?"somente administradores":metadata.announce===false?"todos os membros":"não confirmado";
            await ctx.reply("Grupo atual — consulta ao WhatsApp\nMembros: "+members+"\nAdministradores: "+admins+"\nEnvio de mensagens: "+mode);
            return {ok:true,agentResult:{kind:"member_count",value:members}};
        }
        const criador = metadata.owner || "Não informado";
        const nomeGrupo = metadata.subject || "Sem nome";
        const membros = metadata.participants.length;
        const descricao = metadata.desc || "Sem descrição";

        const texto = `
╔═━✰『 ${getBotEmoji()} ${fonteNYX("INFO GRUPO")} 』━═╗

╠═✰『 ɪᴅᴇɴᴛɪғɪᴄᴀᴄ̧ᴀ̃ᴏ 』
║╎⊹ ࣪ ˖ ${getBotEmoji()} ▸ ${fonteNYX("NOME")}: ${nomeGrupo}
║╎⊹ ࣪ ˖ ${getBotEmoji()} ▸ ${fonteNYX("MEMBROS")}: ${membros}
║╎⊹ ࣪ ˖ ${getBotEmoji()} ▸ ${fonteNYX("ADMINS")}: ${admins}

╠═✰『 ᴅᴇᴛᴀʟʜᴇs 』
║╎⊹ ࣪ ˖ ${getBotEmoji()} ▸ ${fonteNYX("ID")}: ${ctx.chat}
║╎⊹ ࣪ ˖ ${getBotEmoji()} ▸ ${fonteNYX("CRIADOR")}: ${criador}

╠═✰『 ᴅᴇsᴄʀɪᴄ̧ᴀ̃ᴏ 』
${descricao}

╚═━═━═━═━ ${fonteNYX(getBotName())} ━═━═━═━✰
`;

        await ctx.replyNYX(
            {
                image: { url: "./assets/infogrupo.jpg" },
                caption: texto
            },
            "user"
        );
    }
};
