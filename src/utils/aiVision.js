"use strict";
// Explicit owner requests only. No private-media recovery, arbitrary URLs, background
// collection, command execution or persistence of images/analysis.
const {normalizeJid}=require("./aiChatbot");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const MAX_INPUT=4*1024*1024,MAX_OUTPUT=1024*1024;
const TYPES=new Set(["image/jpeg","image/png","image/webp"]);
const PROMPT=/(?<![\p{L}\p{N}_])(?:analis[ea]r?|an[aá]lise|descrev[ea]r?|descri[cç][aã]o|interpret[ea]r?|explic[ae]r?|leia|transcrev[ea]r?|identifi(?:que|car)|o que (?:tem|h[aá]|est[aá])|qual (?:o|a) (?:texto|cor|objeto|conte[uú]do)|que imagem|que foto)(?![\p{L}\p{N}_])/iu;
function selectImage(ctx){
    if(!allowedOwnerChat(ctx)||ctx.naturalOwnerVerified!==true||ctx.isCommand||ctx.isInternal||ctx.isGroup!==ctx.chat.endsWith("@g.us"))return null;
    if(ctx.isGroup?ctx.message.key.participant!==ctx.sender:ctx.sender!==ctx.chat)return null;
    if(typeof ctx.text!=="string"||!PROMPT.test(ctx.text)||ctx.text.length>1200)return null;
    const content=ctx.message.message;
    if(!content||content.ephemeralMessage||content.viewOnceMessage||content.viewOnceMessageV2||content.viewOnceMessageV2Extension)return null;
    const direct=content.imageMessage;
    if(direct)return direct.viewOnce===true?null:direct;
    const info=content.extendedTextMessage?.contextInfo;
    if(!info?.stanzaId||!normalizeJid(info.participant)||normalizeJid(info.participant)!==normalizeJid(ctx.sender)||info.remoteJid&&info.remoteJid!==ctx.chat)return null;
    const q=info.quotedMessage;
    if(!q||q.ephemeralMessage||q.viewOnceMessage||q.viewOnceMessageV2||q.viewOnceMessageV2Extension||q.imageMessage?.viewOnce===true)return null;
    return q.imageMessage||null;
}
function visionError(code){const e=Error(code);e.code=code;return e;}
function approvedMediaLocation(node){
    // Only the WhatsApp media CDN; no arbitrary URL, host, path traversal or redirects.
    const candidates=[node?.url,typeof node?.directPath==="string"&&/^\/[^/\\]/u.test(node.directPath)?"https://mmg.whatsapp.net"+node.directPath:null];
    for(const candidate of candidates){
        if(typeof candidate!=="string"||candidate.length>4096||/[\u0000-\u0020\\]/u.test(candidate))continue;
        try{
            const u=new URL(candidate);
            if(u.origin==="https://mmg.whatsapp.net"&&!u.username&&!u.password&&!u.hash&&u.pathname!=="/")return u.href;
        }catch{}
    }
    throw visionError("vision_format");
}
async function collectImage(node,{download,timeoutMs=15000}={}){
    if(!TYPES.has(node?.mimetype))throw visionError("vision_format");
    const declared=node.fileLength==null?null:Number(node.fileLength);
    if(declared!==null&&(!Number.isSafeInteger(declared)||declared<1||declared>MAX_INPUT))throw visionError("vision_limit");
    const abort=new AbortController();
    const read=download||((n)=>require("@whiskeysockets/baileys").downloadContentFromMessage({mediaKey:n.mediaKey,url:approvedMediaLocation(n)},"image",{options:{signal:abort.signal,timeout:timeoutMs,maxRedirects:0}}));
    let stream,timer,expired=false;
    const operation=(async()=>{
        stream=await read(node);
        if(expired){stream?.destroy?.();throw visionError("vision_timeout");}
        const parts=[];let total=0;
        for await(const chunk of stream){
            if(expired)throw visionError("vision_timeout");
            if(!Buffer.isBuffer(chunk)&&!(chunk instanceof Uint8Array))throw visionError("vision_format");
            total+=chunk.byteLength;
            if(total>MAX_INPUT)throw visionError("vision_limit");
            parts.push(Buffer.from(chunk));
        }
        if(!total)throw visionError("vision_format");
        return Buffer.concat(parts,total);
    })();
    try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;abort.abort();stream?.destroy?.();reject(visionError("vision_timeout"));},timeoutMs);})]);}
    finally{clearTimeout(timer);abort.abort();stream?.destroy?.();}
}
async function prepareImage(bytes){
    try{
        const input=require("sharp")(bytes,{limitInputPixels:16000000,failOn:"error",animated:false});
        const meta=await input.metadata();
        if(!["jpeg","png","webp"].includes(meta.format)||(meta.pages||1)>1)throw visionError("vision_format");
        const image=await input.rotate().resize({width:1280,height:1280,fit:"inside",withoutEnlargement:true}).flatten({background:"#ffffff"}).jpeg({quality:76}).toBuffer();
        if(!image.length||image.length>MAX_OUTPUT)throw visionError("vision_limit");
        return image;
    }catch(e){if(e.code==="vision_limit")throw e;throw visionError("vision_format");}
}
function createVision({download,prepare=prepareImage,ask=(prompt,image)=>require("./aiProviders").askGeminiImage(prompt,image)}={}){
    let active=0;
    return async ctx=>{
        const node=selectImage(ctx);
        if(!node)return null;
        if(active>=2)throw visionError("vision_busy");
        active++;
        try{
            const image=await prepare(await collectImage(node,{download}));
            if(!Buffer.isBuffer(image)||!image.length||image.length>MAX_OUTPUT)throw visionError("vision_limit");
            const result=await ask(ctx.text.trim(),image);
            if(typeof result?.text!=="string"||!result.text.trim())throw visionError("vision_empty");
            return {text:result.text.trim().slice(0,4000),provider:"gemini"};
        }finally{active--;}
    };
}
const analyzeImage=createVision();
module.exports={approvedMediaLocation,selectImage,collectImage,prepareImage,createVision,analyzeImage,MAX_INPUT,MAX_OUTPUT};
