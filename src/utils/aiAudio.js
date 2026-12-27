"use strict";
// Explicit requests for the verified owner's own ordinary voice notes only.
const {normalizeJid}=require("./aiChatbot");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {explicitMediaPrompt}=require("./aiMultimodalIntent");
const {approvedMediaLocation}=require("./aiVision");
const MAX_AUDIO=1024*1024, MAX_SECONDS=60;
const PROMPT=/(?<![\p{L}\p{N}_])(?:transcrev[ae]r?|transcri[cç][aã]o|resum[aei]r?|explique|interprete|traduza|o que (?:eu )?(?:falei|disse)|o que (?:tem|h[aá]) n(?:este|esse|o) [aá]udio)(?![\p{L}\p{N}_])/iu;
const blocked=m=>!m||m.ephemeralMessage||m.viewOnceMessage||m.viewOnceMessageV2||m.viewOnceMessageV2Extension;
function fail(code){const e=Error(code);e.code=code;return e;}
function selectAudio(ctx){
    if(!allowedOwnerChat(ctx)||ctx.naturalOwnerVerified!==true||ctx.isCommand||ctx.isInternal||ctx.isGroup!==ctx.chat.endsWith("@g.us"))return null;
    if(ctx.isGroup?ctx.message.key.participant!==ctx.sender:ctx.sender!==ctx.chat)return null;
    if(!explicitMediaPrompt(ctx.text,PROMPT))return null;
    const current=ctx.message.message;
    if(blocked(current))return null;
    const info=current.extendedTextMessage?.contextInfo;
    if(!info?.stanzaId||!normalizeJid(info.participant)||normalizeJid(info.participant)!==normalizeJid(ctx.sender)||info.remoteJid&&info.remoteJid!==ctx.chat)return null;
    const quoted=info.quotedMessage;
    if(blocked(quoted)||quoted.audioMessage?.viewOnce===true)return null;
    return quoted.audioMessage||null;
}
// Check the Ogg container and Opus header, with a single logical stream and a
// bounded granule position. Actual codec decoding is delegated to the provider.
function validateOggOpus(bytes){
    if(!Buffer.isBuffer(bytes)||bytes.length<47||bytes.length>MAX_AUDIO)throw fail("audio_format");
    let pos=0,serial,sequence=0,last=0n,ended=false;
    while(pos<bytes.length){
        if(ended||pos+27>bytes.length||bytes.toString("ascii",pos,pos+4)!=="OggS"||bytes[pos+4]!==0)throw fail("audio_format");
        const flags=bytes[pos+5],granule=bytes.readBigUInt64LE(pos+6),id=bytes.readUInt32LE(pos+14),seq=bytes.readUInt32LE(pos+18),segments=bytes[pos+26];
        const body=pos+27+segments;
        if(body>bytes.length||!segments||flags&~7||seq!==sequence++)throw fail("audio_format");
        let size=0;for(let i=pos+27;i<body;i++)size+=bytes[i];
        if(body+size>bytes.length)throw fail("audio_format");
        if(pos===0){
            if(!(flags&2)||(flags&1)||size<19||bytes[27]<19||bytes.toString("ascii",body,body+8)!=="OpusHead"||bytes[body+8]!==1||![1,2].includes(bytes[body+9]))throw fail("audio_format");
            serial=id;
        }else if(id!==serial||(flags&2))throw fail("audio_format");
        if(granule!==0xffffffffffffffffn){
            if(granule<last)throw fail("audio_format");
            if(granule>BigInt(MAX_SECONDS*48000+65535))throw fail("audio_limit");
            last=granule;
        }
        ended=!!(flags&4);
        pos=body+size;
    }
    if(!ended||last===0n)throw fail("audio_format");
    return bytes;
}

// Normalize supported mobile voice containers without writing files or allowing
// external inputs. The decoded duration and normalized byte count remain bounded.
function inputFormat(bytes){
    if(bytes.subarray(0,4).toString("ascii")==="OggS")return "ogg";
    if(bytes.length>=12&&bytes.subarray(4,8).toString("ascii")==="ftyp")return "mov";
    if(bytes.length>=7&&bytes[0]===0xff&&(bytes[1]&0xf6)===0xf0)return "aac";
    throw fail("audio_container");
}
async function normalizeAudio(bytes,{timeoutMs=12000}={}){
    if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_AUDIO)throw fail("audio_limit");
    const format=inputFormat(bytes);
    return new Promise((resolve,reject)=>{
        const {spawn}=require("node:child_process");
        const args=["-hide_banner","-loglevel","error","-nostdin","-max_alloc","33554432","-protocol_whitelist","pipe","-threads","1","-f",format,"-i","pipe:0","-map","0:a:0","-vn","-sn","-dn","-map_metadata","-1","-t","61","-ac","1","-ar","48000","-c:a","libopus","-b:a","32k","-threads","1","-f","ogg","pipe:1"];
        const child=spawn("ffmpeg",args,{shell:false,stdio:["pipe","pipe","ignore"],env:{PATH:process.env.PATH||"/usr/bin:/bin",LANG:"C"}});
        const chunks=[];let total=0,settled=false;
        const finish=(error,value)=>{
            if(settled)return;
            settled=true;clearTimeout(timer);
            if(error){child.kill("SIGKILL");reject(error);}else resolve(value);
        };
        const timer=setTimeout(()=>finish(fail("audio_timeout")),timeoutMs);
        child.on("error",()=>finish(fail("audio_decode")));
        child.stdin.on("error",()=>{}); // close/error determines whether output is valid
        child.stdout.on("error",()=>finish(fail("audio_decode")));
        child.stdout.on("data",chunk=>{
            if(settled)return;
            total+=chunk.length;
            if(total>MAX_AUDIO){finish(fail("audio_limit"));return;}
            chunks.push(chunk);
        });
        child.on("close",code=>{
            if(settled)return;
            if(code!==0){finish(fail("audio_decode"));return;}
            try{finish(null,validateOggOpus(Buffer.concat(chunks,total)));}
            catch(error){finish(error);}
        });
        child.stdin.end(bytes);
    });
}
async function collectAudio(node,{download,timeoutMs=15000}={}){
    const mime=String(node?.mimetype||"").trim().toLowerCase();
    if(!/^audio\/(?:ogg|opus|mp4|x-m4a|aac)(?:\s*;\s*codecs\s*=\s*"?[a-z0-9.,_-]+"?)?$/i.test(mime))throw fail("audio_format");
    const declared=node.fileLength==null?null:Number(node.fileLength);
    const seconds=node.seconds==null?null:Number(node.seconds);
    if(declared!==null&&(!Number.isSafeInteger(declared)||declared<1||declared>MAX_AUDIO)||seconds!==null&&(!Number.isSafeInteger(seconds)||seconds<0||seconds>MAX_SECONDS))throw fail("audio_limit");
    const abort=new AbortController();
    const read=download||((n)=>require("@whiskeysockets/baileys").downloadContentFromMessage({mediaKey:n.mediaKey,url:approvedMediaLocation(n)},"audio",{options:{signal:abort.signal,timeout:timeoutMs,maxRedirects:0}}));
    let stream,timer,expired=false;
    const operation=(async()=>{
        stream=await read(node);
        if(expired){stream?.destroy?.();throw fail("audio_timeout");}
        const chunks=[];let total=0;
        for await(const chunk of stream){
            if(expired)throw fail("audio_timeout");
            if(!(chunk instanceof Uint8Array))throw fail("audio_format");
            total+=chunk.byteLength;
            if(total>MAX_AUDIO)throw fail("audio_limit");
            chunks.push(Buffer.from(chunk));
        }
        const bytes=Buffer.concat(chunks,total);
        try{return validateOggOpus(bytes);}
        catch(error){
            if(error.code==="audio_limit")throw error;
            return normalizeAudio(bytes,{timeoutMs:Math.min(timeoutMs,12000)});
        }
    })();
    try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;abort.abort();stream?.destroy?.();reject(fail("audio_timeout"));},timeoutMs);})]);}
    finally{clearTimeout(timer);abort.abort();stream?.destroy?.();}
}
function createAudio({download,ask=(prompt,bytes,options)=>require("./aiProviders").askGeminiAudio(prompt,bytes,options)}={}){
    let active=0;
    return async (ctx,{history=""}={})=>{
        const node=selectAudio(ctx);
        if(!node)return null;
        if(active>=2)throw fail("audio_busy");
        active++;
        try{
            const result=await ask(ctx.text.trim(),await collectAudio(node,{download}),{history});
            if(typeof result?.text!=="string"||!result.text.trim())throw fail("audio_empty");
            return {text:result.text.trim().slice(0,4000),provider:"gemini"};
        }finally{active--;}
    };
}
module.exports={inputFormat,normalizeAudio,selectAudio,collectAudio,validateOggOpus,createAudio,analyzeAudio:createAudio(),MAX_AUDIO,MAX_SECONDS};
