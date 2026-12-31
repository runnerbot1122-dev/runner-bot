"use strict";
// Media validation boundary. The source of the stream is supplied by an
// authorized, independently vetted transport; this module never opens URLs.
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const {createWriteStream}=require("node:fs");
const {Transform}=require("node:stream");
const {pipeline}=require("node:stream/promises");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {convertOpus}=require("./runnerAudioPilotConversion");
const exec=promisify(execFile);
const MAX_INPUT=24*1024*1024,MAX_OUTPUT=12*1024*1024;
const fail=code=>Object.assign(Error(code),{code});
function createVerifiedAudioReader({openApprovedStream,convert=convertOpus,maxInput=MAX_INPUT}={}){
 if(typeof openApprovedStream!=="function"||typeof convert!=="function"||!Number.isInteger(maxInput)||maxInput<1||maxInput>MAX_INPUT)throw fail("PLAY_API_CONFIG_INVALID");
 let active=false;
 return async function readVerifiedAudio(asset){
  const durationMs=asset?.durationMs;
  if(!Number.isInteger(durationMs)||durationMs<1||durationMs>600000)throw fail("PLAY_DURATION_LIMIT");
  if(active)throw fail("PLAY_BUSY");
  active=true;let dir,stream;
  const signal=AbortSignal.timeout(75000);
  try{
   dir=await fs.mkdtemp(path.join(os.tmpdir(),"runner-verified-audio-"));
   const input=path.join(dir,"source.media"),output=path.join(dir,"output.ogg");
   stream=await openApprovedStream(asset,{signal});
   if(!stream||typeof stream.pipe!=="function")throw fail("PLAY_NO_AUDIO");
   let total=0;
   const bounded=new Transform({transform(chunk,enc,cb){
    total+=chunk.length;cb(total>maxInput?fail("PLAY_INPUT_TOO_LARGE"):null,chunk);
   }});
   await pipeline(stream,bounded,createWriteStream(input,{flags:"wx",mode:0o600}),{signal});
   if(!total)throw fail("PLAY_NO_AUDIO");
   const {stdout}=await exec("ffprobe",["-v","error","-protocol_whitelist","file,pipe","-select_streams","a:0","-show_entries","stream=codec_name:format=duration","-of","json",input],{signal,timeout:5000,maxBuffer:65536});
   const meta=JSON.parse(stdout),seconds=Number(meta.format?.duration);
   if(!meta.streams?.[0]?.codec_name||!Number.isFinite(seconds)||seconds<=0||seconds>602||Math.abs(seconds-durationMs/1000)>Math.max(3,durationMs/1000*0.05))throw fail("PLAY_MP3_INVALID");
   await convert(input,output,signal,durationMs);
   const stat=await fs.stat(output);
   if(!stat.isFile()||stat.size<4||stat.size>=MAX_OUTPUT)throw fail("PLAY_MP3_INVALID");
   const {stdout:proof}=await exec("ffprobe",["-v","error","-protocol_whitelist","file,pipe","-select_streams","a:0","-show_entries","stream=codec_name:format=duration,format_name","-of","json",output],{signal,timeout:5000,maxBuffer:65536});
   const check=JSON.parse(proof),outSeconds=Number(check.format?.duration);
   if(check.streams?.[0]?.codec_name!=="opus"||check.format?.format_name!=="ogg"||!Number.isFinite(outSeconds)||outSeconds<=0||outSeconds>602||Math.abs(outSeconds-durationMs/1000)>Math.max(3,durationMs/1000*0.05))throw fail("PLAY_MP3_INVALID");
   return await fs.readFile(output);
  }catch(e){
   if(signal.aborted)throw fail("PLAY_LOCAL_TIMEOUT");
   if(typeof e?.code==="string"&&/^PLAY_[A-Z_]+$/.test(e.code))throw e;
   throw fail("PLAY_MP3_INVALID");
  }finally{stream?.destroy?.();try{if(dir)await fs.rm(dir,{recursive:true,force:true});}finally{active=false;}}
 };
}
module.exports={createVerifiedAudioReader};
