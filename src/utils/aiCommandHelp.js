"use strict";
const {table,sendTable}=require("./aiRichMessages");
const reviewed=Object.freeze({
    antilink:{usage:"antilink 1|0",access:"Admins do grupo ou dono; sujeito às regras do bot",category:"admin"},
    ping:{usage:"ping",access:"Sujeito às permissões e regras do bot",category:"member"},
    fig:{usage:"fig (responda à mídia)",access:"Sujeito às permissões e regras do bot",category:"member"},
    devhost:{usage:"devhost status|resources|version",access:"Dono, no privado",category:"owner"},
    devgithub:{usage:"devgithub repo|branches|commits|ci",access:"Dono, no privado",category:"owner"},
    devupdate:{usage:"devupdate",access:"Dono, no privado",category:"owner"}
});
async function commandHelp(ctx,target,loader=require("../core/loader")){
    const key=String(target||"").toLowerCase();
    if(!Object.hasOwn(reviewed,key)){await ctx.reply("Ajuda detalhada disponível: "+Object.keys(reviewed).join(", "));return;}
    const meta=reviewed[key],cmd=loader.get(key);
    if(!cmd||cmd.category!==meta.category||(meta.category==="owner"&&ctx.isOwner!==true)){await ctx.reply("Ajuda indisponível para este comando.");return;}
    await sendTable(ctx,table("Ajuda — "+key,["Item","Detalhe"],[
        ["O que faz",cmd.description||"Sem descrição"],
        ["Uso",ctx.prefix+meta.usage],
        ["Quem pode usar",meta.access],
        ["Categoria",cmd.category]
    ]));
}
module.exports={commandHelp};
