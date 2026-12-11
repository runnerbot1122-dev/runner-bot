"use strict";
// Read-only capability menu. All actions are fixed local help, not executable commands.
const {randomBytes}=require("node:crypto");
const {scopeFor}=require("./aiMemory");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {sendDraftMenu}=require("./aiDraftMenu");
const {settings}=require("./aiChatbot");
const TTL=5*60*1000,MAX_PENDING=100;
const OPTIONS=Object.freeze({
    image:Object.freeze({label:"Imagens e OCR",description:"Analisar fotos e ler textos",answer:"Envie uma imagem comum com a legenda “Analise esta imagem”. Você pode pedir a leitura de textos visíveis ou fazer perguntas sobre a descrição."}),
    voice:Object.freeze({label:"Conversação por voz",description:"Perguntar e receber áudios",answer:"Com o modo chatbot ativo, grave uma mensagem de voz normal. A resposta será em áudio quando o TTS estiver disponível, ou em texto caso contrário."}),
    pdf:Object.freeze({label:"Documentos PDF",description:"Resumir documentos",answer:"Envie um PDF de até 1 MB com a legenda “Resuma este documento”. Depois, pergunte sobre as informações do resumo por texto ou voz."}),
    video:Object.freeze({label:"Análise de vídeos",description:"Interpretar imagem e fala",answer:"Envie um MP4 comum de até 4 MB e 60 segundos com uma pergunta explícita. A análise pode ter limitações de amostragem."}),
    context:Object.freeze({label:"Contexto multimodal",description:"Continuar o assunto anterior",answer:"O contexto temporário utiliza as últimas três interações, com validade de dez minutos. Não guarda os arquivos originais; se um detalhe não estiver no resumo, reenvie a mídia."})
});
const MENU=Object.freeze({text:"Recursos da IA\nSelecione uma categoria para ver como utilizar.",buttonText:"Ver funcionalidades",rows:Object.freeze(Object.entries(OPTIONS).map(([id,v])=>Object.freeze({id,label:v.label,description:v.description})))});
function recognizes(text){return typeof text==="string"&&/^(?:menu (?:da|de) ia|menu (?:do|de) chatbot|mostr[ae] (?:suas |as )?funcionalidades(?: da ia)?|o que (?:voc[eê]|vc) (?:consegue|pode) fazer)[?!.\s]*$/iu.test(text.trim());}
function parseAction(id){
    if(typeof id!=="string"||id.length>90)return null;
    const m=/^rich_menu\|([a-f0-9]{32})\|([a-z]+)$/.exec(id);
    return m&&Object.hasOwn(OPTIONS,m[2])?{token:m[1],action:m[2]}:null;
}
function createRichMenu({now=Date.now,sendMenu=sendDraftMenu,getSettings=ctx=>settings.get(ctx)}={}){
    const pending=new Map();
    function eligible(ctx){return ctx?.naturalOwnerVerified===true&&allowedOwnerChat(ctx)&&getSettings(ctx)?.mode!=="off";}
    function prune(){for(const [key,value] of pending)if(value.expires<=now())pending.delete(key);}
    async function open(ctx){
        if(!eligible(ctx)||ctx.isInternal||ctx.isCommand||!recognizes(ctx.text))return false;
        prune();
        const scope=scopeFor(ctx).key;
        for(const [key,value] of pending)if(value.scope===scope)pending.delete(key);
        if(pending.size>=MAX_PENDING)pending.delete(pending.keys().next().value);
        const token=randomBytes(16).toString("hex"),record={scope,expires:now()+TTL};
        pending.set(token,record);
        try{await sendMenu({...ctx,command:"richhelp"},MENU,{richToken:token});}
        catch{
            pending.delete(token);
            await ctx.sock.sendMessage(ctx.chat,{text:MENU.text+"\n\n"+Object.values(OPTIONS).map(v=>v.label+": "+v.answer).join("\n\n")},{quoted:ctx.message});
        }
        return true;
    }
    async function select(ctx,id){
        if(!eligible(ctx))return false;
        prune();
        const parsed=parseAction(id);
        if(!parsed)return false;
        const record=pending.get(parsed.token);
        if(!record||record.scope!==scopeFor(ctx).key)return false;
        pending.delete(parsed.token);
        await ctx.sock.sendMessage(ctx.chat,{text:OPTIONS[parsed.action].answer},{quoted:ctx.message});
        return true;
    }
    return {open,select};
}
module.exports={recognizes,parseAction,createRichMenu,richMenu:createRichMenu(),MENU,TTL};
