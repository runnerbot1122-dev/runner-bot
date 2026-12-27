"use strict";
// Explicit owner requests only. No private-media recovery, arbitrary URLs, background
// collection, command execution or persistence of images/analysis.
const {normalizeJid}=require("./aiChatbot");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {explicitMediaPrompt}=require("./aiMultimodalIntent");
const MAX_INPUT=4*1024*1024,MAX_OUTPUT=1024*1024;
const TYPES=new Set(["image/jpeg","image/png","image/webp"]);
const PROMPT=/(?<![\p{L}\p{N}_])(?:analis[ea]r?|an[aá]lise|descrev[ea]r?|descri[cç][aã]o|interpret[ea]r?|explic[ae]r?|leia|transcrev[ea]r?|identifi(?:que|car)|o que (?:tem|h[aá]|est[aá])|qual (?:o|a) (?:texto|cor|objeto|conte[uú]do)|que imagem|que foto)(?![\p{L}\p{N}_])/iu;
function selectImage(ctx){
    if(!allowedOwnerChat(ctx)||ctx.naturalOwnerVerified!==true||ctx.isCommand||ctx.isInternal||ctx.isGroup!==ctx.chat.endsWith("@g.us"))return null;
    if(ctx.isGroup?ctx.message.key.participant!==ctx.sender:ctx.sender!==ctx.chat)return null;
    if(!explicitMediaPrompt(ctx.text,PROMPT))return null;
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
function needsImageDetail(prompt){
 if(typeof prompt!=="string"||prompt.length>1200)return false;
 const s=prompt.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 return /\b(?:print|screenshot|captura|erro|falha|problema|codigo|terminal|console|log|logs|texto|leia|ler|transcrev[ae]|extrai[ar]|extrair|ocr|legenda|compara|compare|diferenca|anterior|errado|certo|corrijo|resolvo|resolver)\b/u.test(s);
}
async function prepareImage(bytes,{detailed=false}={}){
    try{
        const input=require("sharp")(bytes,{limitInputPixels:16000000,failOn:"error",animated:false});
        const meta=await input.metadata();
        if(!["jpeg","png","webp"].includes(meta.format)||(meta.pages||1)>1)throw visionError("vision_format");
        // Text-heavy images benefit from more pixels and 4:4:4 chroma.
        // Preserve the original path for ordinary photos. Never enlarge,
        // exceed the existing 1 MiB provider limit, or retain metadata.
        const attempts=detailed?[[2048,90],[2048,80],[1600,80],[1280,76],[1280,65]]:[[1280,76]];
        for(const [size,quality] of attempts){
            const output=await input.clone().rotate().resize({width:size,height:size,fit:"inside",withoutEnlargement:true}).flatten({background:"#ffffff"}).jpeg({quality,...(detailed?{chromaSubsampling:"4:4:4"}:{})}).toBuffer();
            if(output.length>0&&output.length<=MAX_OUTPUT)return output;
        }
        throw visionError("vision_limit");
    }catch(e){if(e.code==="vision_limit")throw e;throw visionError("vision_format");}
}
const SAFE_CODES=new Set(["tts_format","tts_text","tts_timeout","tts_encode","tts_limit","audio_format","audio_container","audio_decode","audio_limit","audio_timeout","audio_busy","audio_empty","vision_format","vision_limit","vision_timeout","vision_busy","vision_empty","not_configured","unauthorized","rate_limit","timeout","upstream_error","provider_error","empty_response","invalid_request","model_not_found","ECONNRESET","ECONNABORTED","ETIMEDOUT","ENOTFOUND","EAI_AGAIN","ERR_BAD_REQUEST","ERR_BAD_RESPONSE","ERR_CANCELED"]);
function diagnostic(error,phase){
    const raw=error?.status??error?.response?.status??error?.output?.statusCode;
    const status=Number.isInteger(raw)&&raw>=100&&raw<=599?raw:null;
    const code=SAFE_CODES.has(error?.code)?error.code:"unknown_error";
    const reason=require("./aiProviderErrorReason").safeReason(error?.providerReason);
    return {phase:["download","prepare","provider","delivery"].includes(phase)?phase:"unknown",code,status,...(reason?{providerReason:reason}:{})};
}
async function stage(phase,run){
    try{return await run();}
    catch(error){
        // Never preserve provider messages, request objects, URLs or keys.
        const info=diagnostic(error,phase);
        const safe=visionError(info.code);
        safe.visionDiagnostic=info;
        throw safe;
    }
}
function createVision({download,prepare=prepareImage,ask=(prompt,image,options)=>require("./aiProviders").askGeminiImage(prompt,image,options),ocrEnabled=()=>process.env.BOT_AI_LOCAL_OCR==="true",scanText=image=>require("./aiLocalOcr").scanText(image)}={}){
    let active=0;
    return async (ctx,{history=""}={})=>{
        const node=selectImage(ctx);
        if(!node)return null;
        if(active>=2)throw visionError("vision_busy");
        active++;
        try{
            const bytes=await stage("download",()=>collectImage(node,{download}));
            const image=await stage("prepare",async()=>{
                const output=await prepare(bytes,{detailed:needsImageDetail(ctx.text)});
                if(!Buffer.isBuffer(output)||!output.length||output.length>MAX_OUTPUT)throw visionError("vision_limit");
                return output;
            });
            // OCR is supplemental. Its failure must not block ordinary vision.
            let ocrHint="";
            if(needsImageDetail(ctx.text)&&ocrEnabled(ctx)){
                try{ocrHint=require("./aiLocalOcr").sanitizeOcr(await scanText(image));}catch{}
            }
            const result=await stage("provider",async()=>{
                const output=await ask(ctx.text.trim(),image,{history,...(ocrHint?{ocrHint}:{})});
                if(typeof output?.text!=="string"||!output.text.trim())throw visionError("vision_empty");
                return output;
            });
            return {text:result.text.trim().slice(0,4000),provider:"gemini"};
        }finally{active--;}
    };
}
const analyzeImage=createVision();
module.exports={diagnostic,approvedMediaLocation,selectImage,collectImage,prepareImage,needsImageDetail,createVision,analyzeImage,MAX_INPUT,MAX_OUTPUT};
