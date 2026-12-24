"use strict";
const {createHash}=require("node:crypto");
const {normalizeResult,compactDraftOutput}=require("./aiConsoleResult");
const {validateMenu,menuActions,validateMedia}=require("./aiCommandTest");
const hash=s=>createHash("sha256").update(s,"utf8").digest("hex");
function validateArgs(args){
    if(!Array.isArray(args)||args.length>8||args.some(a=>typeof a!=="string"||Buffer.byteLength(a)>100||a.includes("\0")||Buffer.from(a,"utf8").toString("utf8")!==a))throw Error("preview_invalid_args");
    return [...args];
}
// A compact module export is a command preview, not the live WhatsApp bridge.
// An explicit args header also permits declarations before module.exports.
function isPastedCommand(text){
    return typeof text==="string"&&(/^\$[ \t]*(?:\r?\n[ \t]*)?(?:(?:"use strict"|'use strict');?\s*)?module\s*\.\s*exports\s*=(?!=)/u.test(text)||/^\$[ \t]*args(?:[ \t]|\r?\n|$)/u.test(text));
}
function parsePastedCommand(text){
    if(!isPastedCommand(text))return null;
    if(Buffer.byteLength(text)>12000||text.includes("\0"))throw Error("preview_invalid_source");
    let source=text.slice(1).trimStart(),args=[];
    if(/^args(?:[ \t]|\r?\n|$)/u.test(source)){
        const m=/^args[ \t]+([^\r\n]+)\r?\n([\s\S]+)$/u.exec(source);
        if(!m)throw Error("preview_invalid_args");
        try{args=validateArgs(JSON.parse(m[1]));}catch{throw Error("preview_invalid_args");}
        source=m[2];
    }
    if(!source.trim()||Buffer.byteLength(source)>8192||Buffer.from(source,"utf8").toString("utf8")!==source)throw Error("preview_invalid_source");
    return {entry:{source,originalHash:null,currentHash:hash(source)},args};
}
function makePreview(entry,args){
    args=validateArgs(args);
    if(!entry||entry.originalHash!==null||typeof entry.source!=="string"||!entry.source.trim()||Buffer.byteLength(entry.source)>8192||hash(entry.source)!==entry.currentHash)throw Error("preview_invalid_source");
    // Only construct a request here; source is evaluated exclusively inside the existing isolated worker.
    const source=[
        'const __draftModule={exports:{}};',
        'await (async function(module,exports){',
        entry.source,
        '\n})(__draftModule,__draftModule.exports);',
        'const __cmd=__draftModule.exports;',
        'if(!__cmd||typeof __cmd.execute!=="function")throw Error("Comando sem execute");',
        'const __replies=[];',
        'const __reply=async value=>{if(typeof value!=="string"||Buffer.byteLength(value)>1000||__replies.length>=8)throw Error("Resposta fora dos limites da simulação");__replies.push(value);};',
        'const __menu=async menu=>{if(__replies.length>=8||Buffer.byteLength(JSON.stringify(menu)||"")>2000)throw Error("Menu fora dos limites da simulação");__replies.push({type:"menu",menu:structuredClone(menu)});};',
        'const __media=async media=>{if(__replies.length>=8||Buffer.byteLength(JSON.stringify(media)||"")>1200)throw Error("Mídia fora dos limites da simulação");__replies.push({type:"media",media:structuredClone(media)});};',
        'await __cmd.execute(Object.freeze({args:Object.freeze('+JSON.stringify(args)+'),command:Array.isArray(__cmd.name)?__cmd.name[0]:__cmd.name,prefix:"7",isGroup:true,isOwner:false,isAdmin:false,reply:__reply,replyNYX:__reply,replyMenu:__menu,replyMedia:__media,react:async()=>{}}));',
        'return JSON.stringify(__replies);'
    ].join("\n");
    if(Buffer.byteLength(source)>16384||source.includes("\0"))throw Error("preview_invalid_source");
    return {language:"javascript_async",source,hash:hash(source)};
}
async function previewDraft(entry,args,runDraft){
    if(typeof runDraft!=="function")throw Error("runner_unavailable");
    const request=makePreview(entry,args),raw=await runDraft(request);
    if(raw?.hash!==request.hash)throw Error("unconfirmed_result");
    const r=normalizeResult(raw);
    return {...r,output:compactDraftOutput(r,request.language)};
}
// Parse the complete successful result before rendering any output. Never execute its contents.
function decodePreviewMessages(r){
    if(r.status!=="passed")return [{type:"text",text:r.label+(r.truncated?" (saída truncada)":"")}];
    if(r.truncated)return [{type:"text",text:"Saída excedeu o limite."}];
    const invalid=()=>[{type:"text",text:"Não foi possível identificar a resposta do comando."}];
    let values;
    try{values=JSON.parse(r.output);}catch{return invalid();}
    if(!Array.isArray(values)||values.length>8)return invalid();
    const safeText=text=>normalizeResult({status:"passed",exitCode:0,output:text}).output;
    try{
        const messages=values.map(v=>{
            if(typeof v==="string"&&Buffer.byteLength(v)<=1000)return {type:"text",text:safeText(v)};
            if(v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===2&&v.type==="media"&&Object.hasOwn(v,"media"))return {type:"media",media:validateMedia(v.media)};
            if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==2||v.type!=="menu"||!Object.hasOwn(v,"menu"))throw Error("invalid_reply");
            const menu=validateMenu(v.menu);
            return {type:"menu",menu:validateMenu(menu.rows?{text:safeText(menu.text),buttonText:safeText(menu.buttonText),rows:menu.rows.map(b=>({id:b.id,label:safeText(b.label),description:safeText(b.description)}))}:{text:safeText(menu.text),buttons:menu.buttons.map(b=>({id:b.id,label:safeText(b.label)}))})};
        }).filter(m=>m.type!=="text"||m.text.trim());
        if(messages.filter(m=>m.type==="media").length>1||messages.filter(m=>m.type==="menu").length>1)return invalid();
        return messages.length?messages:[{type:"text",text:"(sem resposta)"}];
    }catch{return invalid();}
}
function formatPreviewMessage(m){
    if(m.type==="media")return "[Mídia simulada] "+m.media.kind+" — "+(m.media.fileName||m.media.fixture);
    return m.type==="text"?m.text:(m.menu.rows?"[Lista simulada]\n":"[Menu simulado]\n")+m.menu.text+"\n"+menuActions(m.menu).map(b=>b.label+" — "+b.id+(b.description?" ("+b.description+")":"")).join("\n");
}
function formatPreviewOutput(r){
    return decodePreviewMessages(r).map(formatPreviewMessage).join("\n");
}
module.exports={makePreview,previewDraft,validateArgs,isPastedCommand,parsePastedCommand,formatPreviewOutput,decodePreviewMessages,formatPreviewMessage};
