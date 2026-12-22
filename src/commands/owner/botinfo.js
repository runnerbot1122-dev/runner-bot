const config =
    require("../../config/config");

const {
    requireOwner
} = require("../../utils/checkPermission");

const { getBotName } = require("../../utils/botNameStore");

const database =
    require("../../database/database");

const path =
    require("path");



module.exports = {


name:"botinfo",


description:
"Informações do bot",



execute: async(ctx)=>{

        requireOwner(ctx);


const usuarios =
    Object.keys(
        database.users
    ).length;



const grupos =
    Object.keys(
        database.groups
    ).length;



const memoria =
(
    process.memoryUsage()
        .heapUsed /
    1024 /
    1024
)
.toFixed(2);



const uptime =
    Math.floor(
        process.uptime()
        /
        60
    );



// Opt-in pilot: keep the established botinfo card untouched.
const nativeVariant = ctx.args?.length === 2 && String(ctx.args[0]).toLowerCase() === "tabela" ? ({nativa:"classic",unificada:"unified"})[String(ctx.args[1]).toLowerCase()] : undefined;
const tableImage = ctx.args?.length === 2 && String(ctx.args[0]).toLowerCase() === "tabela" && String(ctx.args[1]).toLowerCase() === "imagem";
if (tableImage || nativeVariant === "classic" || nativeVariant === "unified" || (ctx.args?.length === 1 && String(ctx.args[0]).toLowerCase() === "tabela")) {
    const {authorizeNativeTable}=require("../../utils/aiNativeTableAuthorization");
    if (!authorizeNativeTable(ctx)) {
        await ctx.reply("O modo tabela é exclusivo do dono.");
        return;
    }
    const {settings}=require("../../utils/aiChatbot");
    const mode=settings.get(ctx).mode;
    const labels={owner:"Dono",all:"Todos",tag:"Menção",off:"Desativado"};
    const safe=(v,max=100)=>String(v??"Não informado").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu," ").trim().slice(0,max)||"Não informado";
    const table={
        title:"Informações do bot",
        headers:["Configuração","Valor"],
        rows:[
            ["Nome",safe(getBotName())],
            ["Estado","Online"],
            ["Versão",safe(config.version)],
            ["Prefixo",safe(ctx.prefix)],
            ["Chatbot",labels[mode]||"Não informado"],
            ["Usuários cadastrados",usuarios],
            ["Grupos cadastrados",grupos],
            ["Heap utilizado",memoria+" MB"],
            ["Node.js",process.version],
            ["Tempo online",uptime+" minutos"]
        ]
    };
    if(tableImage){
        await require("../../utils/aiTableImage").sendTableImage(ctx,table);
    }else if(nativeVariant === "classic" || nativeVariant === "unified"){
        await require("../../utils/aiNativeTableTransport").submitNativeTable(ctx,table,{variant:nativeVariant});
    }else{
        await require("../../utils/aiRichTable").sendRichTable(ctx,table);
    }
    return;
}

await ctx.replyNYX(

{

image:{

    url:
    path.join(
        process.cwd(),
        "assets",
        "botinfo.jpg"
    )

},


caption:

`╭━━━〔 ${getBotName()} 〕━━━╮

𝖲𝖸𝖲𝖳𝖤𝖬

Status:
ONLINE

Nome:
${getBotName()}

Versão:
${config.version}


𝖢𝖱𝖤𝖠𝖳𝖮𝖱

${config.creator}


𝖣𝖠𝖳𝖠𝖡𝖠𝖲𝖤

Usuários:
${usuarios}

Grupos:
${grupos}


𝖲𝖤𝖱𝖵𝖤𝖱

Memória:
${memoria} MB

Node:
${process.version}

Uptime:
${uptime} minutos


╰━━━━━━━━━━━━━━╯`

},

"user"

);


}

};
