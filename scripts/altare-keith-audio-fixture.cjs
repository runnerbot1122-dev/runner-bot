"use strict";
// One fixed public-domain archival sample, not a general-purpose downloader.
const https=require("node:https");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const exec=promisify(execFile);
const SAMPLE="https://www.youtube.com/watch?v=xSdHina-fTk";
const SAMPLE_ID="xSdHina-fTk";
const KEITH="https://keithhostdeploysite-a8kpl608-dc294965e2c7.herokuapp.com";
const err=code=>Object.assign(new Error(code),{code});
function request(url,maxBytes,timeout,label){
 return new Promise((resolve,reject)=>{
  const started=Date.now();
  let request,finished=false;
  const finish=(error,result)=>{
   if(finished)return;
   finished=true;clearTimeout(timer);
   if(error)reject(error);else resolve(result);
  };
  const timer=setTimeout(()=>{finish(err("TIMEOUT"));request?.destroy();},timeout);
  try{
   request=https.get(url,{agent:false,headers:{"Accept":"*/*","User-Agent":"Altare-Audio-Fixture/1.0"}},res=>{
    const status=res.statusCode||0;
    const type=String(res.headers["content-type"]||"").split(";")[0].toLowerCase();
    console.log("[AUDIO_CHECK] "+label+" HTTP="+status+" type="+(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type)?type:"unknown")+" elapsed_ms="+(Date.now()-started));
    if(status<200||status>=300){finish(err("HTTP_"+status));res.destroy();return;}
    if(Number(res.headers["content-length"])>maxBytes){finish(err("SIZE_LIMIT"));res.destroy();return;}
    const chunks=[];let bytes=0;
    res.on("data",chunk=>{bytes+=chunk.length;if(bytes>maxBytes){finish(err("SIZE_LIMIT"));res.destroy();return;}chunks.push(chunk);});
    res.on("end",()=>finish(null,{buffer:Buffer.concat(chunks),type}));
    res.on("error",e=>finish(e));
    res.on("aborted",()=>finish(err("RESPONSE_ABORTED")));
   });
   request.on("error",e=>finish(e));
  }catch(e){finish(e);}
 });
}
async function main(){
 let stage="metadata",dir;
 console.log("[AUDIO_CHECK] START sample=NASA_APOLLO11_ARCHIVE node="+process.versions.node);
 try{
  const endpoint=new URL("/download/audio",KEITH);
  endpoint.searchParams.set("url",SAMPLE);
  const response=await request(endpoint,65536,30000,"KEITH");
  let payload;
  try{payload=JSON.parse(response.buffer.toString("utf8"));}catch{throw err("INVALID_JSON");}
  if(payload.status!==true||typeof payload.result!=="string")throw err("PROVIDER_REFUSED");
  let media;
  try{media=new URL(payload.result);}catch{throw err("INVALID_RESULT_URL");}
  if(media.protocol!=="https:"||media.hostname!=="api-cloud.my.id"||media.port||media.username||media.password||media.pathname!=="/downloader/ytmp3"||media.searchParams.get("url")!==SAMPLE_ID)throw err("UNEXPECTED_RESULT_URL");
  console.log("[AUDIO_CHECK] METADATA_OK");
  stage="media";
  const audio=await request(media,12*1024*1024,45000,"API_CLOUD");
  if(audio.buffer.length===0||/json|html|^text\//.test(audio.type))throw err("NOT_AUDIO");
  console.log("[AUDIO_CHECK] BYTES="+audio.buffer.length);
  stage="validation";
  dir=await fs.mkdtemp(path.join(os.tmpdir(),"altare-audio-fixture-"));
  const file=path.join(dir,"sample.mp3");
  await fs.writeFile(file,audio.buffer,{mode:0o600,flag:"wx"});
  const {stdout}=await exec("ffprobe",["-v","error","-protocol_whitelist","file,pipe","-select_streams","a:0","-show_entries","stream=codec_name:format=duration","-of","json",file],{timeout:10000,maxBuffer:65536});
  const probe=JSON.parse(stdout);
  const duration=Number(probe.format?.duration);
  if(probe.streams?.[0]?.codec_name!=="mp3"||!Number.isFinite(duration)||duration<=0)throw err("INVALID_MP3");
  console.log("[AUDIO_CHECK] MP3_OK duration_seconds="+duration.toFixed(2));
  console.log("[AUDIO_CHECK] PASS");
 }catch(e){
  const code=/^[A-Z0-9_]{1,50}$/.test(String(e?.code||""))?e.code:"UNKNOWN";
  console.log("[AUDIO_CHECK] FAIL stage="+stage+" code="+code);
 }finally{
  if(dir)await fs.rm(dir,{recursive:true,force:true});
  console.log("[AUDIO_CHECK] DONE");
 }
}
main().catch(()=>{console.error("[AUDIO_CHECK] FAILED");process.exitCode=1;});
