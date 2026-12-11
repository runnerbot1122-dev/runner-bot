"use strict";
// Stateless speech generation, fixed synthetic voice, bounded PCM and pipe-only encoding.
const {spawn}=require("node:child_process");
const {validateOggOpus,MAX_AUDIO}=require("./aiAudio");
const {AIProviderError}=require("./aiProviders");
const MAX_TEXT=900, SAMPLE_RATE=24000, MAX_PCM=SAMPLE_RATE*2*60;
const MODEL="gemini-3.8-flash-lite-tts";
function fail(code){return Object.assign(Error(code),{code});}
async function defaultRequest(config){
    try{return (await require("axios")(config)).data;}
    catch(e){
        const status=e?.response?.status;
        const code=status===404?"model_not_found":status===401||status===403?"unauthorized":status===429?"rate_limit":status===400?"invalid_request":status>=500?"upstream_error":e?.code==="ECONNABORTED"||e?.code==="ETIMEDOUT"?"timeout":"provider_error";
        const error=new AIProviderError("Speech generation failed",{provider:"gemini",code,status:Number.isInteger(status)?status:null,retryable:false});
        const retryAfter=e?.response?.headers?.["retry-after"];
        if(status===429&&typeof retryAfter==="string"&&/^\d{1,2}$/.test(retryAfter))error.retryAfterSeconds=Number(retryAfter);
        throw error;
    }
}
function speechText(text){
    if(typeof text!=="string")return "";
    // Don't interpret model output as speech control markup or execute it.
    const value=text.replace(/<[^<>]{0,200}>/g," ").replace(/[<>|]/g," ").replace(/[*_\x60#]/g,"").replace(/\s+/g," ").trim();
    return value.length>MAX_TEXT?"":value;
}
function parsePcm(data){
    if(data?.status!=="completed"||!Array.isArray(data.steps))throw fail("tts_format");
    const blocks=data.steps.filter(s=>s?.type==="model_output"&&Array.isArray(s.content)).flatMap(s=>s.content.filter(c=>c?.type==="audio"));
    if(blocks.length!==1)throw fail("tts_format");
    const block=blocks[0],mime=String(block.mime_type||"").toLowerCase();
    if(!/^audio\/l16(?:\s*;\s*(?:codec=pcm|rate=24000|channels=1))*$/.test(mime))throw fail("tts_format");
    const encoded=block.data;
    if(typeof encoded!=="string"||!encoded.length||encoded.length>Math.ceil(MAX_PCM/3)*4||encoded.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw fail("tts_format");
    const pcm=Buffer.from(encoded,"base64");
    if(pcm.length<4800||pcm.length>MAX_PCM||pcm.length%2||pcm.toString("base64")!==encoded)throw fail("tts_format");
    return pcm;
}
async function requestSpeech(text,{request=defaultRequest}={}){
    const transcript=speechText(text);
    if(!transcript)throw fail("tts_text");
    const key=String(process.env.GEMINI_API_KEY||"").trim();
    if(!key)throw fail("not_configured");
    const response=await require("./aiProviderRecovery").requestWithRecovery(request,{
        method:"POST",url:"https://generativelanguage.googleapis.com/v1beta/interactions",
        headers:{"x-goog-api-key":key,Accept:"application/json","Content-Type":"application/json"},
        timeout:45000,maxRedirects:0,maxBodyLength:16384,maxContentLength:4*1024*1024,
        data:{model:MODEL,store:false,stream:false,
            input:[{type:"user_input",content:[{type:"text",text:transcript,annotations:[{type:"speech_metadata",style:"Natural conversational Brazilian Portuguese, clear and neutral delivery"}]}]}],
            response_format:{type:"audio",mime_type:"audio/l16",sample_rate:SAMPLE_RATE},
            generation_config:{speech_config:[{voice:"Kore"}]}
        }
    },"gemini",{allowRateLimitRetry:true});
    return parsePcm(response);
}
async function encodeVoice(pcm,{timeoutMs=12000}={}){
    if(!Buffer.isBuffer(pcm)||pcm.length<4800||pcm.length>MAX_PCM||pcm.length%2)throw fail("tts_format");
    return new Promise((resolve,reject)=>{
        const child=spawn("ffmpeg",["-hide_banner","-loglevel","error","-nostdin","-max_alloc","33554432","-protocol_whitelist","pipe","-f","s16le","-ar",String(SAMPLE_RATE),"-ac","1","-i","pipe:0","-map","0:a:0","-map_metadata","-1","-ac","1","-ar","48000","-c:a","libopus","-application","voip","-b:a","32k","-threads","1","-f","ogg","pipe:1"],{shell:false,stdio:["pipe","pipe","ignore"],env:{PATH:process.env.PATH||"/usr/bin:/bin",LANG:"C"}});
        let settled=false,total=0;const chunks=[];
        function finish(error,value){
            if(settled)return;
            settled=true;clearTimeout(timer);
            if(error){child.kill("SIGKILL");reject(error);}else resolve(value);
        }
        const timer=setTimeout(()=>finish(fail("tts_timeout")),timeoutMs);
        child.on("error",()=>finish(fail("tts_encode")));
        child.stdin.on("error",()=>{});
        child.stdout.on("error",()=>finish(fail("tts_encode")));
        child.stdout.on("data",chunk=>{
            if(settled)return;
            total+=chunk.length;
            if(total>MAX_AUDIO){finish(fail("tts_limit"));return;}
            chunks.push(chunk);
        });
        child.on("close",code=>{
            if(settled)return;
            if(code!==0){finish(fail("tts_encode"));return;}
            try{finish(null,validateOggOpus(Buffer.concat(chunks,total)));}
            catch{finish(fail("tts_encode"));}
        });
        child.stdin.end(pcm);
    });
}
async function synthesizeVoice(text){return encodeVoice(await requestSpeech(text));}
module.exports={speechText,parsePcm,requestSpeech,encodeVoice,synthesizeVoice,MAX_TEXT,MAX_PCM,MODEL};
