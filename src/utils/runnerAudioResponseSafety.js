"use strict";
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const {execFile}=require("node:child_process"),{promisify}=require("node:util");
const exec=promisify(execFile);
const MAX_BYTES=12*1024*1024;
const fail=code=>Object.assign(Error(code),{code});
const codes=new Set(["PLAY_SEARCH_FAILED","PLAY_LOCAL_DOWNLOAD_FAILED","PLAY_LOCAL_TIMEOUT","PLAY_MP3_INVALID","PLAY_MP3_TOO_LARGE","PLAY_DURATION_LIMIT","PLAY_BUSY","PLAY_NO_AUDIO"]);
function safeError(error,fallback,signal){
 return fail(signal?.aborted||error?.name==="AbortError"||error?.name==="TimeoutError"?"PLAY_LOCAL_TIMEOUT":codes.has(error?.code)?error.code:fallback);
}
// A caller deadline does not cancel an SDK that ignores abort signals.
// Retain the pending slot until the SDK settles, to avoid accumulating requests.
function createDeadlineCall(){
 let pending=false;
 return async function call(operation,signal){
  if(signal.aborted)throw fail("PLAY_LOCAL_TIMEOUT");
  if(pending)throw fail("PLAY_BUSY");
  pending=true;
  let abort;
  const task=Promise.resolve().then(operation).finally(()=>{pending=false;});
  try{
   const deadline=new Promise((_,reject)=>{abort=()=>reject(fail("PLAY_LOCAL_TIMEOUT"));signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();});
   return await Promise.race([task,deadline]);
  }finally{if(abort)signal.removeEventListener("abort",abort);}
 };
}
async function boundedAudio(response){
 if(!response.ok||!response.body)throw fail("PLAY_LOCAL_DOWNLOAD_FAILED");
 const raw=response.headers.get("content-length"),length=raw===null?null:Number(raw);
 if(length!==null&&(!Number.isSafeInteger(length)||length<1||length>=MAX_BYTES)){await response.body.cancel().catch(()=>{});throw fail("PLAY_MP3_TOO_LARGE");}
 const reader=response.body.getReader(),chunks=[];
 let total=0,done=false;
 try{
  for(;;){const part=await reader.read();if(part.done){done=true;break;}total+=part.value.byteLength;if(total>=MAX_BYTES)throw fail("PLAY_MP3_TOO_LARGE");chunks.push(Buffer.from(part.value));}
  if(!total||length!==null&&length!==total)throw fail("PLAY_MP3_INVALID");
  return Buffer.concat(chunks,total);
 }finally{if(!done)await reader.cancel().catch(()=>{});reader.releaseLock();}
}
async function verifyMp3(buffer,signal){
 let dir;
 try{
  dir=await fs.mkdtemp(path.join(os.tmpdir(),"runner-audio-check-"));
  const input=path.join(dir,"audio.mp3");
  await fs.writeFile(input,buffer,{flag:"wx",mode:0o600,signal});
  const {stdout}=await exec("ffprobe",["-v","error","-protocol_whitelist","file,pipe","-select_streams","a:0","-show_entries","stream=codec_name:format=duration,format_name","-of","json",input],{signal,timeout:5000,maxBuffer:65536});
  const data=JSON.parse(stdout),duration=Number(data.format?.duration);
  if(data.streams?.[0]?.codec_name!=="mp3"||data.format?.format_name!=="mp3"||!Number.isFinite(duration)||duration<=0)throw fail("PLAY_MP3_INVALID");
  if(duration>602)throw fail("PLAY_DURATION_LIMIT");
 }catch(error){throw safeError(error,"PLAY_MP3_INVALID",signal);}
 finally{if(dir)await fs.rm(dir,{recursive:true,force:true});}
}
module.exports={safeError,createDeadlineCall,boundedAudio,verifyMp3};
