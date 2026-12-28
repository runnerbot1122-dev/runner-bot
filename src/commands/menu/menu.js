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
        if(ctx.args?.length===1&&ctx.args[0].toLowerCase()==="card")return require("../../utils/gitplogMenuCard").sendQuickMenuCard(ctx);
        if(ctx.args?.length===1&&ctx.args[0].toLowerCase()==="image")return require("../../utils/gitplogMenuCard").sendImageMenuCard(ctx);
        if(ctx.args?.length===1&&ctx.args[0].toLowerCase()==="location")return require("../../utils/gitplogMenuCard").sendMenuCard(ctx);
        await sendMenuPrincipal(
            ctx,
            "principal.jpg"
        );

    }

};
