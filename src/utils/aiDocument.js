"use strict";
// PDFs are opaque data, sent only on an explicit verified-owner request.
const {normalizeJid}=require("./aiChatbot");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {explicitMediaPrompt}=require("./aiMultimodalIntent");
const {approvedMediaLocation}=require("./aiVision");
// Bound the full inline PDF, including Base64 expansion at the provider.
const MAX_PDF=8*1024*1024,MAX_PDF_BODY=12*1024*1024;
const LARGE_PDF=2*1024*1024;
const PROMPT=/(?<![\p{L}\p{N}_])(?:analis[ea]r?|an[aá]lise|resum[aei]r?|descrev[ea]r?|explique|interprete|leia|extraia|transcreva|traduza|o que (?:tem|h[aá]|diz)|quais? (?:s[aã]o|[eé])|qual (?:o|a))(?![\p{L}\p{N}_])/iu;
const blocked=m=>!m||m.ephemeralMessage||m.viewOnceMessage||m.viewOnceMessageV2||m.viewOnceMessageV2Extension;
function fail(code){const e=Error(code);e.code=code;return e;}
function ordinaryDocument(content){
    if(blocked(content))return null;
    const inner=content.documentWithCaptionMessage?.message;
    if(inner&&blocked(inner))return null;
    const doc=content.documentMessage||inner?.documentMessage;
    return doc?.viewOnce===true?null:doc||null;
}
function documentCaption(content,{botName=()=>require("./botNameStore").getBotName()}={}){
    const doc=ordinaryDocument(content);
    if(doc?.mimetype!=="application/pdf"||typeof doc.caption!=="string")return "";
    const caption=doc.caption.trim();
    if(doc.contextInfo?.expiration||doc.contextInfo?.ephemeralSettingTimestamp||caption.length>1200)return "";
    if(explicitMediaPrompt(caption,PROMPT))return caption;
    const name=typeof botName==="function"?botName():botName;
    return require("./aiAddressedMedia").isNameOnly(caption,name)?caption:"";
}
function selectDocument(ctx,options){
    if(!allowedOwnerChat(ctx)||ctx.naturalOwnerVerified!==true||ctx.isCommand||ctx.isInternal||ctx.isGroup!==ctx.chat.endsWith("@g.us"))return null;
    if(ctx.isGroup?ctx.message.key.participant!==ctx.sender:ctx.sender!==ctx.chat)return null;
    if(typeof ctx.text!=="string"||!ctx.text.trim()||ctx.text.length>1200)return null;
    const current=ctx.message.message;
    if(blocked(current))return null;
    // Direct ordinary PDF captions and explicit same-sender replies are supported.
    const direct=ordinaryDocument(current);
    if(direct)return documentCaption(current,options)===ctx.text.trim()?direct:null;
    if(!explicitMediaPrompt(ctx.text,PROMPT))return null;
    const info=current.extendedTextMessage?.contextInfo;
    if(!info?.stanzaId||!normalizeJid(info.participant)||normalizeJid(info.participant)!==normalizeJid(ctx.sender)||info.remoteJid&&info.remoteJid!==ctx.chat)return null;
    return ordinaryDocument(info.quotedMessage);
}
function validatePdf(bytes){
    if(!Buffer.isBuffer(bytes)||bytes.length<20)throw fail("document_format");
    if(bytes.length>MAX_PDF)throw fail("document_limit");
    // Envelope check, not a complete PDF parser. Never execute embedded content locally.
    if(!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytes.subarray(0,12).toString("ascii")))throw fail("document_format");
    if(!/%%EOF[\x00\t\n\f\r ]*$/.test(bytes.subarray(-1024).toString("latin1")))throw fail("document_format");
    return bytes;
}
async function collectDocument(node,{download,timeoutMs=30000}={}){
    if(node?.mimetype!=="application/pdf")throw fail("document_format");
    const declared=node.fileLength==null?null:Number(node.fileLength);
    if(declared!==null&&(!Number.isSafeInteger(declared)||declared<1||declared>MAX_PDF))throw fail("document_limit");
    const abort=new AbortController();
    const read=download||((n)=>require("@whiskeysockets/baileys").downloadContentFromMessage({mediaKey:n.mediaKey,url:approvedMediaLocation(n)},"document",{options:{signal:abort.signal,timeout:timeoutMs,maxRedirects:0}}));
    let stream,timer,expired=false;
    const operation=(async()=>{
        stream=await read(node);
        if(expired){stream?.destroy?.();throw fail("document_timeout");}
        const parts=[];let total=0;
        for await(const chunk of stream){
            if(expired)throw fail("document_timeout");
            if(!(chunk instanceof Uint8Array))throw fail("document_format");
            total+=chunk.byteLength;
            if(total>MAX_PDF)throw fail("document_limit");
            parts.push(Buffer.from(chunk));
        }
        return validatePdf(Buffer.concat(parts,total));
    })();
    try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;abort.abort();stream?.destroy?.();reject(fail("document_timeout"));},timeoutMs);})]);}
    finally{clearTimeout(timer);abort.abort();stream?.destroy?.();}
}
function createDocument({download,ask=(prompt,bytes,options)=>require("./aiProviders").askGeminiDocument(prompt,bytes,options),botName=()=>require("./botNameStore").getBotName()}={}){
    let active=0,largeActive=false;
    return async (ctx,{history=""}={})=>{
        const node=selectDocument(ctx,{botName});
        if(!node)return null;
        // Unknown size reserves the large slot before download. Do not run two
        // large uploads simultaneously, even if fileLength is missing or false.
        const size=node.fileLength==null?null:Number(node.fileLength);
        const large=size===null||!Number.isSafeInteger(size)||size>LARGE_PDF;
        if(active>=2||largeActive||(large&&active>0))throw fail("document_busy");
        active++;if(large)largeActive=true;
        let upgraded=false;
        try{
            const bytes=await collectDocument(node,{download});
            if(bytes.length>LARGE_PDF&&!large){
                if(active!==1||largeActive)throw fail("document_busy");
                largeActive=true;upgraded=true;
            }
            const prompt=explicitMediaPrompt(ctx.text,PROMPT)?ctx.text.trim():"Resuma este PDF.";
            const result=await ask(prompt,bytes,{history});
            if(typeof result?.text!=="string"||!result.text.trim())throw fail("document_empty");
            return {text:result.text.trim().slice(0,4000),provider:"gemini"};
        }finally{active--;if(large||upgraded)largeActive=false;}
    };
}
module.exports={documentCaption,selectDocument,validatePdf,collectDocument,createDocument,analyzeDocument:createDocument(),MAX_PDF,MAX_PDF_BODY,LARGE_PDF};
