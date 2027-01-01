"use strict";
// Deterministic semantic fast path: reviewed intents map to the existing tool
// registry, not arbitrary command names or generated executable code.
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
function normalize(value){
    return value.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[ \t]+/g," ").trim();
}
function cleanRequest(text,botName=""){
    if(typeof text!=="string"||Buffer.byteLength(text)>500||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return "";
    let value=normalize(text);
    const name=typeof botName==="string"?normalize(botName):"";
    value=value.replace(/^(?:ei|oi|opa|fala)[ ,!:\-]+/u,"");
    if(name&&value.startsWith(name)&&/^[ ,!:\-]/.test(value.slice(name.length)))value=value.slice(name.length).replace(/^[ ,!:\-]+/,"");
    value=value.replace(/^por favor[, ]+/u,"").replace(/[.!?]+$/u,"").replace(/(?:,? por favor| pfv| pra mim| para mim| ai)$/u,"").trim();
    value=value.replace(/^(?:eu )?(?:quero que (?:voce|vc)|preciso que (?:voce|vc)|gostaria que (?:voce|vc)|voce pode|vc pode|pode|consegue|voce consegue|vc consegue)\s+/u,"");
    return value.trim();
}
const INTENTS=Object.freeze([
    {pattern:/^(?:test(?:e|a|ar)|verifi(?:que|ca|car)|chec(?:a|ar|que)) (?:o |seu )?(?:tempo de resposta|ping|latencia)(?: do bot)?$/,name:"bot_ping"},
    {pattern:/^(?:qual (?:e|o) |quanto (?:e|esta) )(?:o )?(?:seu ping|tempo de resposta do bot|ping do bot)$/,name:"bot_ping"},
    {pattern:/^(?:mostr(?:e|a|ar|asse)|exib(?:a|ir|isse)|abr(?:a|e|ir|isse)|envi(?:e|a|ar|asse)) (?:o |a |seu |teu )?(?:menu principal|menu completo|catalogo de comandos|lista (?:de|dos) comandos(?: do bot)?)$/,name:"show_menu"},
    {pattern:/^(?:mostr(?:e|a|ar)|exib(?:a|ir)|envi(?:e|a|ar)) (?:as |suas )?(?:informacoes|detalhes) (?:do bot|sobre o bot)$/,name:"show_bot_info"},
    {pattern:/^(?:mostr(?:e|a|ar)|abr(?:a|e|ir)|exib(?:a|ir)) (?:o |seu )?menu (?:de inteligencia artificial|das funcoes de ia)$/,name:"show_ai_menu"},
    {pattern:/^(?:mostr(?:e|a|ar)|consult(?:e|a|ar)|verifi(?:que|ca|car)|chec(?:a|ar|que)) (?:o |a )?(?:uso de memoria|uso de cpu|consumo de ram|memoria ram)(?: do bot| do processo| do servidor)?$/,name:"query_hosting",args:{view:"resources"}},
    {pattern:/^(?:qual (?:e|a)|mostr(?:e|a|ar)|consult(?:e|a|ar)) (?:a )?(?:versao atual do node(?:\.js)?|versao do node(?:\.js)? em execucao)$/,name:"query_hosting",args:{view:"version"}},
    {pattern:/^(?:me )?(?:d[eai]|mand[ea]|envi[ea]) (?:um )?conselho(?: aleatorio)?$/,name:"random_advice"},
    {pattern:/^(?:me )?(?:motiv[ea]|mand[ea] uma mensagem motivacional|envi[ea] uma mensagem motivacional)$/,name:"motivation"},
    {pattern:/^(?:lanc(?:e|a|ar)|jog(?:ue|a|ar)|rol(?:e|a|ar)) (?:um |o )?dado(?: virtual)?(?: de seis faces)?$/,name:"roll_dice"}
].map(rule=>Object.freeze({...rule,args:Object.freeze(rule.args||{})})));
function resolveIntent(text,botName){
    const value=cleanRequest(text,botName);
    if(!value)return null;
    const math=/^(?:calcule|calcula|calcular|quanto (?:e|da)|qual (?:e )?o resultado de)\s+([0-9.,+\-*/×÷()\s]+)$/.exec(value);
    if(math){try{require("./safeArithmetic").calculate(math[1]);return {name:"calculate",arguments:{expression:math[1].trim()}};}catch{return null;}}
    const matches=INTENTS.filter(rule=>rule.pattern.test(value));
    if(matches.length!==1)return null;
    const rule=matches[0];
    return {name:rule.name,arguments:{...rule.args}};
}
function resolveVerifiedIntent(ctx,botName){
    if(ctx?.naturalOwnerVerified!==true||!allowedOwnerChat(ctx)||ctx.isCommand||ctx.isInternal)return null;
    const m=ctx.message?.message;
    if(!m||m.ephemeralMessage||m.viewOnceMessage||m.viewOnceMessageV2||m.viewOnceMessageV2Extension||m.extendedTextMessage?.contextInfo?.quotedMessage)return null;
    const direct=m.conversation||m.extendedTextMessage?.text;
    if(typeof direct!=="string"||typeof ctx.text!=="string"||direct.trim()!==ctx.text.trim())return null;
    return resolveIntent(ctx.text,botName);
}
// Fast media dispatch follows the current user's explicit operation, never
// a caption or instruction embedded inside the quoted media.
function resolveMediaIntent(text,botName){
 const s=cleanRequest(text,botName);
 if(!s||/\b(?:nao|nunca|jamais|exemplo|simule|finja|hipotetico)\b/.test(s))return null;
 const rules=[
  [/^(?:(?:execute|executa|rode|use) (?:o )?comando saudio|(?:faz|faca|cria|crie|gera|gere|transforma|transforme|converta|converte) (?:(?:esse|este|essa|esta|o|a|um|uma) )?(?:(?:video|audio|midia) (?:em|numa|em uma) )?(?:(?:uma|a) )?(?:figurinha|sticker) (?:com som|com audio|sonora|sonoro))$/,"make_sound_sticker"],
  [/^(?:(?:execute|executa|rode|use) (?:o )?comando (?:toimg|toimage)|(?:transforma|transforme|converte|converta) (?:essa |esta |a )?(?:figurinha|sticker) (?:em|para) (?:uma )?(?:imagem|foto|png))$/,"sticker_to_image"],
  [/^(?:(?:execute|executa|rode|use) (?:o )?comando togif|(?:transforma|transforme|converte|converta) (?:essa |esta |a )?(?:figurinha|sticker) (?:em|para) (?:um )?(?:gif|video|mp4))$/,"sticker_to_video"],
  [/^(?:(?:execute|executa|rode|use) (?:o )?comando somfig|(?:extrai|extraia|tira|tire|manda|envia|envie) (?:o )?(?:som|audio) d(?:a|essa|esta) (?:figurinha|sticker))$/,"extract_sticker_sound"],
  [/^(?:(?:execute|executa|rode|use) (?:o )?comando (?:stickerinfo|figinfo)|(?:mostra|mostre|consulta|consulte) (?:as )?(?:informacoes|dados) d(?:a|essa|esta) (?:figurinha|sticker))$/,"sticker_information"],
  [/^(?:faz|faca|cria|crie|gera|gere|transforma|transforme|converta|converte) (?:(?:essa|esta|esse|este|a|o|uma|um) )?(?:(?:imagem|video|audio|foto|midia) (?:em|numa|em uma) )?(?:uma )?(?:figurinha|sticker)$/,"make_sticker"]
 ];
 const rule=rules.find(([pattern])=>pattern.test(s));
 return rule?{name:rule[1],arguments:{}}:null;
}
function verifiedMediaIntent(ctx,botName){
 if(ctx?.naturalOwnerVerified!==true||!allowedOwnerChat(ctx)||ctx.isCommand||ctx.isInternal||ctx.aiToolCall)return null;
 const m=ctx.message?.message;
 if(!require("./aiOrdinaryContext").ordinary(m))return null;
 const body=m.conversation||m.extendedTextMessage?.text||m.imageMessage?.caption||m.videoMessage?.caption;
 if(typeof body!=="string"||typeof ctx.text!=="string"||body.trim()!==ctx.text.trim())return null;
 const call=resolveMediaIntent(body,botName);
 if(!call)return null;
 const registry=require("./aiCommandRegistry");
 const valid=call.name==="make_sticker"?registry.hasStickerMedia(ctx):registry.hasOrdinaryMedia(ctx,call.name==="make_sound_sticker"?"sound":"sticker");
 return valid?call:null;
}
module.exports={resolveIntent,resolveVerifiedIntent,resolveMediaIntent,verifiedMediaIntent};
