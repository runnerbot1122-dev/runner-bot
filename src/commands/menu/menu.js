const sendMenuPrincipal =
    require("../../utils/sendMenuReferencia.funcionando");


module.exports = {

    name: [
        "menu",
        "help"
    ],

    description:
        "Menu principal do bot",


    execute: async(ctx) => {

        if(ctx.command==="help"&&ctx.args?.length===1)return require("../../utils/aiCommandHelp").commandHelp(ctx,ctx.args[0]);
        await sendMenuPrincipal(
            ctx,
            "principal.jpg"
        );

    }

};
