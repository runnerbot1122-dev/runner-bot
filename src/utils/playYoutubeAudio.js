"use strict";
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {mkdtemp,readFile,rm,lstat}=require("node:fs/promises");
const {join,dirname}=require("node:path");
const {tmpdir}=require("node:os");
const run=promisify(execFile);
const worker=require.resolve("../../scripts/play-ytmp3.mjs");
const MAX=32*1024*1024;
const VIDEO=/^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/;
const err=code=>Object.assign(Error(code),{code});
function isExternalAudioEnabled(value=process.env.RUNNER_MEDIA_EXTERNAL_AUDIO_ENABLED){return value==="true";}
function isAuthorizedExternal(link,configured=process.env.RUNNER_MEDIA_AUTHORIZED_VIDEO_IDS){
  const match=typeof link==="string"&&VIDEO.exec(link);
  return Boolean(match&&typeof configured==="string"&&configured.length<=12000&&configured.split(",").map(x=>x.trim()).some(x=>/^[A-Za-z0-9_-]{11}$/.test(x)&&x===match[1]));
}
async function checkedFile(filename){
  const info=await lstat(filename);
  if(!info.isFile()||info.size<1||info.size>MAX)throw err("YTMP3_INVALID_AUDIO");
}
const probe=async(filename,whitelist)=>{
  await checkedFile(filename);
  const {stdout}=await run("ffprobe",["-v","error","-protocol_whitelist","file","-format_whitelist",whitelist,"-show_entries","format=format_name,duration:stream=codec_name,codec_type","-of","json",filename],{env:{PATH:process.env.PATH},timeout:10000,killSignal:"SIGKILL"});
  const data=JSON.parse(stdout);
  const audio=data.streams?.filter(s=>s.codec_type==="audio")||[];
  if(audio.length!==1||data.streams.some(s=>!["audio","video"].includes(s.codec_type))||!Number.isFinite(Number(data.format?.duration))||Number(data.format.duration)<=0||Number(data.format.duration)>1800)throw err("YTMP3_INVALID_AUDIO");
  return {format:data.format.format_name,audio:audio[0]};
};
async function readExternalMp3(filename){
  try{
    const {format,audio}=await probe(filename,"mp3");
    if(format!=="mp3"||audio.codec_name!=="mp3")throw err("YTMP3_INVALID_AUDIO");
    return {buffer:await readFile(filename),format:"mp3",mimetype:"audio/mpeg"};
  }catch{throw err("YTMP3_INVALID_AUDIO");}
}
async function normalizeAudio(input,output){
  try{
    const {format,audio}=await probe(input,"mp3,mov,matroska,ogg,wav");
    if(format==="mp3"&&audio.codec_name==="mp3")return await readExternalMp3(input);
    if(!["aac","opus","vorbis","mp3","pcm_s16le"].includes(audio.codec_name))throw err("YTMP3_INVALID_AUDIO");
    await run("ffmpeg",["-nostdin","-v","error","-protocol_whitelist","file","-format_whitelist","mp3,mov,matroska,ogg,wav","-i",input,"-map","0:a:0","-vn","-sn","-dn","-c:a","libmp3lame","-b:a","128k","-fs",String(MAX),"-n",output],{env:{PATH:process.env.PATH},timeout:45000,killSignal:"SIGKILL"});
    return await readExternalMp3(output);
  }catch{throw err("YTMP3_INVALID_AUDIO");}
}
async function downloadExternalAudio(link){
  if(!isExternalAudioEnabled()||!isAuthorizedExternal(link))throw err("EXTERNAL_NOT_AUTHORIZED");
  const dir=await mkdtemp(join(tmpdir(),"runner-play-"));
  try{
    try{
      const packageRoot=dirname(dirname(dirname(require.resolve("social-dl/ytmp3"))));
      // Do not grant the third-party worker subprocess access, session access,
      // bot credentials, cookies or proxy configuration. Fail closed if it
      // cannot resolve the authorized recording within this boundary.
      await run(process.execPath,["--permission","--allow-fs-read="+worker,"--allow-fs-read="+packageRoot,"--allow-fs-read="+dir,"--allow-fs-write="+dir,worker,VIDEO.exec(link)[1]],{cwd:dir,env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir},timeout:90000,killSignal:"SIGKILL",maxBuffer:128*1024});
    }catch{throw err("YTMP3_DOWNLOAD_FAILED");}
    return await normalizeAudio(join(dir,"source.m4a"),join(dir,"audio.mp3"));
  }finally{await rm(dir,{recursive:true,force:true});}
}
module.exports={isExternalAudioEnabled,isAuthorizedExternal,readExternalMp3,normalizeAudio,downloadExternalAudio};
