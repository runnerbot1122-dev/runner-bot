"use strict";
const {normalizeJid}=require("./aiChatbot");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {explicitMediaPrompt}=require("./aiMultimodalIntent");
const {approvedMediaLocation}=require("./aiVision");
const MAX_VIDEO=4*1024*1024,MAX_SECONDS=60;
const PROMPT=/(?<![\p{L}\p{N}_])(?:analis[ea]r?|an[aá]lise|resum[aei]r?|descrev[ea]r?|explique|interprete|transcreva|traduza|o que (?:acontece|aconteceu|tem|h[aá]|diz|est[aá] acontecendo))(?![\p{L}\p{N}_])/iu;
const blocked=m=>!m||m.ephemeralMessage||m.viewOnceMessage||m.viewOnceMessageV2||m.viewOnceMessageV2Extension;
function fail(code){const e=Error(code);e.code=code;return e;}
// Explicit temporal requests can request more samples without changing
// normal video analysis. A bounded movie duration comes from the MP4 header,
// not from WhatsApp metadata or a model's estimated timestamp.
function needsTemporalDetail(text){
    if(typeof text!=="string"||text.length>1200)return false;
    const s=text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
    return /\b(?:cena por cena|quadro a quadro|frame a frame|segundo a segundo|linha do tempo|cronologia|timestamps?|em que momento|em qual momento|em qual segundo|em que segundo|quando aparece|quando acontece)\b/u.test(s);
}
function selectVideo(ctx){
    if(!allowedOwnerChat(ctx)||ctx.naturalOwnerVerified!==true||ctx.isCommand||ctx.isInternal||ctx.isGroup!==ctx.chat.endsWith("@g.us"))return null;
    if(ctx.isGroup?ctx.message.key.participant!==ctx.sender:ctx.sender!==ctx.chat)return null;
    if(!explicitMediaPrompt(ctx.text,PROMPT)&&!needsTemporalDetail(ctx.text))return null;
    const current=ctx.message.message;
    if(blocked(current))return null;
    if(current.videoMessage)return current.videoMessage.viewOnce===true?null:current.videoMessage;
    const info=current.extendedTextMessage?.contextInfo;
    if(!info?.stanzaId||!normalizeJid(info.participant)||normalizeJid(info.participant)!==normalizeJid(ctx.sender)||info.remoteJid&&info.remoteJid!==ctx.chat)return null;
    const q=info.quotedMessage;
    return blocked(q)||q.videoMessage?.viewOnce===true?null:q.videoMessage||null;
}
// Bounded MP4 envelope validation; this does not decode or guarantee valid tracks.
// Accept conventional non-fragmented MP4 with an explicit movie duration.
function boxes(bytes,start,end){
    const result=[];let pos=start;
    while(pos<end){
        if(result.length>=4096||end-pos<8)throw fail("video_format");
        const size=bytes.readUInt32BE(pos),type=bytes.toString("ascii",pos+4,pos+8);
        // Reject extended/indefinite sizes in this initial implementation.
        if(size<8||size>end-pos)throw fail("video_format");
        result.push({type,start:pos+8,end:pos+size});pos+=size;
    }
    return result;
}
function videoDurationSeconds(bytes){
    if(!Buffer.isBuffer(bytes)||bytes.length<32)throw fail("video_format");
    if(bytes.length>MAX_VIDEO)throw fail("video_limit");
    const top=boxes(bytes,0,bytes.length);
    if(top[0]?.type!=="ftyp"||top[0].end-top[0].start<8||top.filter(b=>b.type==="moov").length!==1||top.some(b=>b.type==="moof")||!top.some(b=>b.type==="mdat"&&b.end>b.start))throw fail("video_format");
    const moov=top.find(b=>b.type==="moov");
    const children=boxes(bytes,moov.start,moov.end);
    const headers=children.filter(b=>b.type==="mvhd");
    if(headers.length!==1||children.some(b=>b.type==="mvex")||!children.some(b=>b.type==="trak"))throw fail("video_format");
    const {start,end}=headers[0],version=bytes[start];
    let scale,duration;
    if(version===0&&end-start>=20){scale=bytes.readUInt32BE(start+12);duration=BigInt(bytes.readUInt32BE(start+16));}
    else if(version===1&&end-start>=32){scale=bytes.readUInt32BE(start+20);duration=bytes.readBigUInt64BE(start+24);}
    else throw fail("video_format");
    if(!scale||duration<=0n)throw fail("video_format");
    if(duration>BigInt(scale)*BigInt(MAX_SECONDS))throw fail("video_limit");
    return Number(duration)/scale;
}
function validateMp4(bytes){
    videoDurationSeconds(bytes);
    return bytes;
}
function videoAnalysisPlan(prompt,bytes){
    const seconds=videoDurationSeconds(bytes);
    if(!needsTemporalDetail(prompt))return Object.freeze({mode:"standard",seconds});
    const fps=seconds<=30?4:2;
    return Object.freeze({mode:"temporal",seconds,fps,maxSamples:Math.ceil(seconds*fps)});
}
async function collectVideo(node,{download,timeoutMs=15000}={}){
    if(node?.mimetype!=="video/mp4")throw fail("video_format");
    const declared=node.fileLength==null?null:Number(node.fileLength),seconds=node.seconds==null?null:Number(node.seconds);
    if(declared!==null&&(!Number.isSafeInteger(declared)||declared<1||declared>MAX_VIDEO)||seconds!==null&&(!Number.isSafeInteger(seconds)||seconds<0||seconds>MAX_SECONDS))throw fail("video_limit");
    const abort=new AbortController();
    const read=download||((n)=>require("@whiskeysockets/baileys").downloadContentFromMessage({mediaKey:n.mediaKey,url:approvedMediaLocation(n)},"video",{options:{signal:abort.signal,timeout:timeoutMs,maxRedirects:0}}));
    let stream,timer,expired=false;
    const operation=(async()=>{
        stream=await read(node);
        if(expired){stream?.destroy?.();throw fail("video_timeout");}
        const chunks=[];let total=0;
        for await(const chunk of stream){
            if(expired)throw fail("video_timeout");
            if(!(chunk instanceof Uint8Array))throw fail("video_format");
            total+=chunk.byteLength;
            if(total>MAX_VIDEO)throw fail("video_limit");
            chunks.push(Buffer.from(chunk));
        }
        return validateMp4(Buffer.concat(chunks,total));
    })();
    try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;abort.abort();stream?.destroy?.();reject(fail("video_timeout"));},timeoutMs);})]);}
    finally{clearTimeout(timer);abort.abort();stream?.destroy?.();}
}
function createVideo({download,ask=(prompt,bytes,options)=>require("./aiProviders").askGeminiVideo(prompt,bytes,options)}={}){
    let active=0;
    return async (ctx,{history=""}={})=>{
        const node=selectVideo(ctx);
        if(!node)return null;
        if(active>=1)throw fail("video_busy");
        active++;
        try{
            const result=await ask(ctx.text.trim(),await collectVideo(node,{download}),{history});
            if(typeof result?.text!=="string"||!result.text.trim())throw fail("video_empty");
            return {text:result.text.trim().slice(0,4000),provider:"gemini"};
        }finally{active--;}
    };
}
module.exports={selectVideo,validateMp4,collectVideo,createVideo,analyzeVideo:createVideo(),videoDurationSeconds,needsTemporalDetail,videoAnalysisPlan,MAX_VIDEO,MAX_SECONDS};
