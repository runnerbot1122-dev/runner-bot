"use strict";
const fs=require("node:fs/promises");
const {createWriteStream}=require("node:fs");
const {pipeline}=require("node:stream/promises");
const {Transform}=require("node:stream");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const os=require("node:os"),path=require("node:path");
const exec=promisify(execFile);
const ID=/^[A-Za-z0-9_-]{11}$/;
const MAX_INPUT=24*1024*1024,MAX_OUTPUT=12*1024*1024,MAX_SECONDS=600;
const fail=code=>Object.assign(Error(code),{code});
const DIAGNOSTIC_CODES=new Set(["AGE_RESTRICTED","AUTH_FAILED","BOT_CHECK","INVALID_ARGUMENT","INVALID_STATE","INVALID_URL","MEMBERS_ONLY","NO_FORMAT","NOT_FOUND","NOT_STARTED","PLAYER_SOLVE_FAILED","PREMIUM_ONLY","PRIVATE","RATE_LIMITED","REGION_BLOCKED","REQUEST_FAILED","ERR_MODULE_NOT_FOUND","ERR_REQUIRE_ESM","ERR_PACKAGE_PATH_NOT_EXPORTED","ECONNRESET","ECONNREFUSED","ENOTFOUND","EAI_AGAIN","ETIMEDOUT","UND_ERR_CONNECT_TIMEOUT","UND_ERR_SOCKET","ENOSPC","EACCES","ENOENT"]);
function localDiagnostic(error,phase,signal){
 const code=signal.aborted||error?.name==="TimeoutError"||error?.name==="AbortError"?"PLAY_LOCAL_TIMEOUT":"PLAY_LOCAL_DOWNLOAD_FAILED";
 const result=fail(code);
 result.localPhase=phase;
 result.providerCode=DIAGNOSTIC_CODES.has(error?.code)?error.code:error instanceof TypeError?"TYPE_ERROR":error instanceof SyntaxError?"SYNTAX_ERROR":"UNKNOWN";
 if(DIAGNOSTIC_CODES.has(error?.cause?.code))result.providerCause=error.cause.code;
 for(const status of [error?.status,error?.statusCode,error?.cause?.status,error?.cause?.statusCode])if(Number.isInteger(status)&&status>=100&&status<=599){result.status=status;break;}
 return result;
}
const watch=id=>"https://www.youtube.com/watch?v="+id;
function videoId(value){
 if(typeof value!=="string")return null;
 if(ID.test(value))return value;
 try{
  const u=new URL(value);
  if(u.protocol!=="https:"||u.username||u.password||u.port)return null;
  const id=u.hostname==="youtu.be"?u.pathname.slice(1):["www.youtube.com","youtube.com","m.youtube.com"].includes(u.hostname)&&u.pathname==="/watch"?u.searchParams.get("v"):null;
  return ID.test(id||"")?id:null;
 }catch{return null;}
}
function boundedInput(max){
 let total=0;
 return new Transform({transform(chunk,encoding,cb){total+=chunk.length;cb(total>max?fail("PLAY_INPUT_TOO_LARGE"):null,chunk);}});
}
function safeText(value,max){return String(value||"").replace(/[\x00-\x1f\x7f]/g," ").trim().slice(0,max);}
async function convertMp3(input,output,signal){
 try{
  await exec("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","file,pipe","-threads","1","-i",input,"-map","0:a:0","-vn","-sn","-dn","-map_metadata","-1","-c:a","libmp3lame","-b:a","128k","-threads","1","-fs",String(MAX_OUTPUT),output],{signal,timeout:30000,maxBuffer:64*1024});
  const st=await fs.stat(output);
  if(!st.isFile()||st.size<1||st.size>=MAX_OUTPUT)throw fail("PLAY_MP3_INVALID");
  const {stdout}=await exec("ffprobe",["-v","error","-protocol_whitelist","file,pipe","-select_streams","a:0","-show_entries","stream=codec_name:format=duration","-of","json",output],{signal,timeout:5000,maxBuffer:64*1024});
  const p=JSON.parse(stdout);
  if(p.streams?.[0]?.codec_name!=="mp3"||!Number.isFinite(Number(p.format?.duration))||Number(p.format.duration)<=0||Number(p.format.duration)>MAX_SECONDS+2)throw fail("PLAY_MP3_INVALID");
 }catch(e){if(e?.code==="PLAY_MP3_INVALID")throw e;throw fail(signal?.aborted?"PLAY_LOCAL_TIMEOUT":"PLAY_CONVERSION_FAILED");}
}
function createLocalMedia({search=async query=>require("yt-search")(query),loadSdk=()=>import("@distube/ytdl-core"),convert=convertMp3}={}){
 let searching=false,downloading=false,sdkClient=null;
 // One in-memory SDK instance per media service. Provider denials are returned
 // unchanged through the existing diagnostics; no alternate identity or retry.
 async function searchTracks(query){
  if(searching)throw fail("PLAY_BUSY");
  if(typeof query!=="string"||!query.trim()||query.length>200)throw fail("PLAY_QUERY_TOO_LONG");
  const direct=videoId(query.trim());
  searching=true;
  let timer;
  // Keep the slot until the underlying search settles, even after the caller times out.
  const task=Promise.resolve().then(()=>search(direct?{videoId:direct}:query)).finally(()=>{searching=false;});
  try{
   const result=await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(fail("PLAY_LOCAL_TIMEOUT")),15000);})]);
   const list=direct?[result]:Array.isArray(result?.videos)?result.videos:[];
   const first=list[0];if(!first)return [];
   const id=videoId(first.videoId||first.url);
   if(!id||(direct&&id!==direct))throw fail("PLAY_SEARCH_FAILED");
   const seconds=Number(first.seconds);
   if(!Number.isFinite(seconds)||seconds<=0||seconds>MAX_SECONDS)throw fail("PLAY_DURATION_LIMIT");
   return [{videoId:id,title:safeText(first.title,200)||"Áudio",artist:safeText(first.author?.name||first.author,120),link:watch(id),duration_ms:seconds*1000,thumbnailUrl:"https://i.ytimg.com/vi/"+id+"/hqdefault.jpg"}];
  }catch(e){if(typeof e?.code==="string"&&/^PLAY_[A-Z_]+$/.test(e.code))throw e;throw fail("PLAY_SEARCH_FAILED");}
  finally{clearTimeout(timer);}
 }
 async function downloadTrack(link){
  const id=videoId(link);
  if(!id)throw fail("PLAY_INVALID_VIDEO");
  if(downloading)throw fail("PLAY_BUSY");
  downloading=true;let dir,stream,phase="sdk_import";
  const signal=AbortSignal.timeout(75000);
  try{
   if(!sdkClient){
    const {Ytdl,Quality}=await loadSdk();
    if(typeof Ytdl!=="function"||Quality?.HighestAudio===undefined)throw fail("PLAY_SDK_UNAVAILABLE");
    phase="sdk_init";
    sdkClient={yt:new Ytdl({timeoutMs:15000}),Quality};
   }
   const {yt,Quality}=sdkClient;
   phase="metadata";
   const info=await yt.getInfo(watch(id),{signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
   const details=info?.videoDetails;
   if(details?.id!==id)throw fail("PLAY_INVALID_VIDEO");
   const seconds=Number(details.lengthSeconds);
   if(!Number.isFinite(seconds)||seconds<=0||seconds>MAX_SECONDS||details.isLive)throw fail("PLAY_DURATION_LIMIT");
   if(!info.formats?.some(f=>f.hasAudio&&!f.hasVideo&&!f.isDrm&&!f.isLive))throw fail("PLAY_NO_AUDIO");
   phase="temporary_file";
   dir=await fs.mkdtemp(path.join(os.tmpdir(),"runner-local-play-"));
   const input=path.join(dir,"input.media"),output=path.join(dir,"output.mp3");
   phase="stream";
   stream=yt.download(info,{quality:Quality.HighestAudio,filter:{hasAudio:true,hasVideo:false,isDrm:false,isLive:false},signal});
   await pipeline(stream,boundedInput(MAX_INPUT),createWriteStream(input,{flags:"wx",mode:0o600}),{signal});
   phase="conversion";
   await convert(input,output,signal);
   phase="output";
   const st=await fs.stat(output);
   if(!st.isFile()||st.size<1||st.size>=MAX_OUTPUT)throw fail("PLAY_MP3_INVALID");
   const buffer=await fs.readFile(output),title=safeText(details.title,200)||"Áudio";
   const fileName=(title.replace(/[\\/:*?"<>|]/g,"_").slice(0,90)||"audio")+".mp3";
   return {buffer,title,artist:safeText(details.author?.name,120),fileName,format:"mp3",mimetype:"audio/mpeg",thumbnailUrl:"https://i.ytimg.com/vi/"+id+"/hqdefault.jpg"};
  }catch(e){if(typeof e?.code==="string"&&/^PLAY_[A-Z_]+$/.test(e.code))throw e;throw localDiagnostic(e,phase,signal);}
  finally{stream?.destroy();try{if(dir)await fs.rm(dir,{recursive:true,force:true});}finally{downloading=false;}}
 }
 return {searchTracks,downloadTrack};
}
module.exports={createLocalMedia,localMedia:createLocalMedia(),convertMp3};
