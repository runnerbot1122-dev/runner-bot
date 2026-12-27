module.exports = {
    name: "sorte",
    description: "Escolhe uma opção aleatória",
    execute: async (ctx) => {
        const opcoes = ctx.args.length
            ? ctx.args
            : ["sim", "não", "talvez"];
        const index = Math.floor(Math.random() * opcoes.length);
        const escolha = opcoes[index];
        await ctx.reply(`🍀 Minha escolha: *${escolha}*.`);
        return {ok:true,agentResult:{kind:"option_index",value:index+1}};
    }
};
