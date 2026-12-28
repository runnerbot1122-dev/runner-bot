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
const QUICK=Object.freeze({text:"Qual recurso você quer conhecer?",buttons:Object.freeze(["voice","pdf","image"].map(id=>Object.freeze({id,label:OPTIONS[id].label})))});
const CAROUSEL=Object.freeze({text:"Explore os recursos da IA deslizando os cartões.",cards:Object.freeze(["voice","pdf","image","video","context"].map(asset=>Object.freeze({asset,text:OPTIONS[asset].label+" — "+OPTIONS[asset].description,button:Object.freeze({id:asset,label:"Saiba mais"})})))});
function recognizesCarousel(text){return typeof text==="string"&&/^(?:carrossel da ia|carrossel de recursos|mostre (?:os )?recursos em carrossel|menu em carrossel)[?!.\s]*$/iu.test(text.trim());}
const NAV=Object.freeze([{id:"back",label:"Ver menu"},{id:"close",label:"Encerrar"}].map(Object.freeze));
function recognizesQuick(text){return typeof text==="string"&&/^(?:menu r[aá]pido|op[cç][oõ]es r[aá]pidas|respostas r[aá]pidas)[?!.\s]*$/iu.test(text.trim());}
function recognizes(text){return typeof text==="string"&&/^(?:menu (?:da|de) ia|menu (?:do|de) chatbot|mostr[ae] (?:suas |as )?funcionalidades(?: da ia)?|o que (?:voc[eê]|vc) (?:consegue|pode) fazer)[?!.\s]*$/iu.test(text.trim());}
function parseAction(id){
    if(typeof id!=="string"||id.length>90)return null;
    const m=/^rich_menu\|([a-f0-9]{32})\|([a-z]+)$/.exec(id);
    return m&&(Object.hasOwn(OPTIONS,m[2])||m[2]==="back"||m[2]==="close"||/^option[a-e]$/.test(m[2]))?{token:m[1],action:m[2]}:null;
}
function createRichMenu({now=Date.now,sendMenu=sendDraftMenu,sendCarousel=require("./aiRichCarousel").sendRichCarousel,getSettings=ctx=>settings.get(ctx),contextStore=require("./aiMultimodalContext").context,sendText=require("./aiTextReplyDelivery").sendText}={}){
    const pending=new Map();
    function eligible(ctx){return ctx?.naturalOwnerVerified===true&&allowedOwnerChat(ctx)&&getSettings(ctx)?.mode!=="off";}
    function prune(){for(const [key,value] of pending)if(value.expires<=now())pending.delete(key);}
    async function present(ctx,input,kind,fallback,answers=null,onDelivered){
        prune();
        const scope=scopeFor(ctx).key;
        for(const [key,value] of pending)if(value.scope===scope)pending.delete(key);
        if(pending.size>=MAX_PENDING)pending.delete(pending.keys().next().value);
        const token=randomBytes(16).toString("hex");
        const offered=input.rows||input.buttons||input.cards.map(c=>c.button);
        const labels=new Map(offered.map(item=>[item.id,kind==="carousel"&&!answers?OPTIONS[item.id]?.label:item.label]));
        const topic=typeof ctx.text==="string"?ctx.text.trim().slice(0,240):"";
        const record={scope,kind,answers,labels,topic,expires:now()+TTL,actions:new Set(offered.map(item=>item.id))};
        pending.set(token,record);
        let receipt;
        try{receipt=await (kind==="carousel"?sendCarousel:sendMenu)({...ctx,command:"richhelp"},input,{richToken:token});}
        catch(error){
            // The relay might have succeeded despite the error. Keep the scoped
            // token usable if the user sees the menu; never send a duplicate.
            if(error?.code==="ai_reply_submission_uncertain")return true;
            if(pending.get(token)===record)pending.delete(token);
            receipt=await sendText({...ctx,isInternal:false,isCommand:false},{text:fallback});
        }
        if(typeof onDelivered==="function")onDelivered(receipt);
        return true;
    }
    const helpText=()=>MENU.text+"\n\n"+Object.values(OPTIONS).map(v=>v.label+": "+v.answer).join("\n\n");
    async function open(ctx){
        if(!eligible(ctx)||ctx.isInternal||ctx.isCommand)return false;
        if(recognizesCarousel(ctx.text))return present(ctx,CAROUSEL,"carousel",helpText());
        if(recognizesQuick(ctx.text))return present(ctx,QUICK,"quick",QUICK.text+"\n\n"+QUICK.buttons.map(b=>OPTIONS[b.id].label+": "+OPTIONS[b.id].answer).join("\n\n"));
        if(!recognizes(ctx.text))return false;
        return present(ctx,MENU,"list",helpText());
    }
    async function presentPlan(ctx,input){
        if(!eligible(ctx)||ctx.isCommand||ctx.isInternal)return false;
        const {parsePlan,fallbackText}=require("./aiRichResponse");
        const plan=parsePlan(JSON.stringify(input));
        if(!plan||plan.format==="text")return false;
        if(plan.format==="carousel"&&plan.assets){
            const cards=plan.assets.map(asset=>CAROUSEL.cards.find(c=>c.asset===asset));
            const fallback=plan.text+"\n\n"+plan.assets.map(asset=>OPTIONS[asset].label+": "+OPTIONS[asset].answer).join("\n\n");
            return present(ctx,{text:plan.text,cards},"carousel",fallback);
        }
        const choices=plan.options.map((o,i)=>({id:"option"+"abcde"[i],label:o.label,description:o.description}));
        const answers=new Map(choices.map((o,i)=>[o.id,plan.options[i].answer]));
        if(plan.format==="carousel"){
            const cards=choices.map(o=>({asset:o.id,title:o.label,text:o.label+" — "+o.description,button:{id:o.id,label:o.label}}));
            return present(ctx,{text:plan.text,cards},"carousel",fallbackText(plan),answers);
        }
        const menu=plan.format==="quick"?{text:plan.text,buttons:choices.map(({id,label})=>({id,label}))}:{text:plan.text,buttonText:"Ver opções",rows:choices};
        // Native adapter text limits are enforced independently of the planner.
        return present(ctx,menu,"generated",fallbackText(plan),answers);
    }
    function clear(ctx){
        const scope=scopeFor(ctx).key;
        for(const [token,record] of pending)if(record.scope===scope)pending.delete(token);
    }
    async function select(ctx,id){
        if(!eligible(ctx))return false;
        prune();
        const parsed=parseAction(id);
        if(!parsed)return false;
        const record=pending.get(parsed.token);
        if(!record||record.scope!==scopeFor(ctx).key||!record.actions.has(parsed.action))return false;
        pending.delete(parsed.token);
        if(parsed.action==="back")return present(ctx,MENU,"list",helpText());
        if(parsed.action==="close"){
            await ctx.sock.sendMessage(ctx.chat,{text:"Interação encerrada. Você pode continuar conversando normalmente."},{quoted:ctx.message});
            return true;
        }
        const answer=record.answers?record.answers.get(parsed.action):OPTIONS[parsed.action]?.answer;
        const label=record.labels.get(parsed.action);
        if(typeof answer!=="string"||typeof label!=="string")return false;
        // Only an authenticated, offered, unexpired and consumed callback can
        // create this read-only history entry. Never store the action token.
        const task=contextStore.begin({...ctx,isInternal:false,isCommand:false});
        const prompt="Assunto: "+(record.topic||"Recursos da IA")+" | Opção selecionada: "+label;
        if(!record.answers&&(record.kind==="quick"||record.kind==="carousel")){
            await present(ctx,{text:answer,buttons:NAV},"navigation",answer,null,receipt=>contextStore.complete(task,"selection",prompt,answer,receipt));
        }else{
            const receipt=await sendText({...ctx,isInternal:false,isCommand:false},{text:answer});
            contextStore.complete(task,"selection",prompt,answer,receipt);
        }
        return true;
    }
    return {open,select,presentPlan,clear};
}
module.exports={recognizes,recognizesQuick,recognizesCarousel,parseAction,createRichMenu,richMenu:createRichMenu(),MENU,QUICK,CAROUSEL,OPTIONS,TTL};
