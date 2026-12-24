"use strict";
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {spawn}=require("node:child_process");
const {validateOggOpus}=require("./aiAudio");
const fail=code=>Object.assign(Error(code),{code});
function run(cmd,args,{cwd,timeoutMs}){
 return new Promise((resolve,reject)=>{
  const child=spawn(cmd,args,{cwd,env:{PATH:process.env.PATH||"/usr/bin:/bin",LANG:"C",OMP_NUM_THREADS:"1"},shell:false,stdio:"ignore"});
  let timedOut=false,settled=false;
  const timer=setTimeout(()=>{timedOut=true;child.kill("SIGKILL");},timeoutMs);
  function finish(error){if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve();}
  child.once("error",()=>finish(fail("audio_decode")));
  child.once("close",code=>finish(timedOut?fail("audio_timeout"):code===0?null:fail("audio_decode")));
 });
}
function createTranscriber({root=()=>process.env.RUNNER_LOCAL_WHISPER_DIR,execute=run,tempRoot=os.tmpdir()}={}){
 let busy=false;
 return async bytes=>{
  validateOggOpus(bytes);
  if(busy)throw fail("audio_busy");
  busy=true;let tmp;
  try{
   const dir=typeof root==="function"?root():root;
   if(typeof dir!=="string"||!path.isAbsolute(dir))throw fail("not_configured");
   const bin=path.join(dir,"whisper-cli"),model=path.join(dir,"ggml-tiny.bin");
   for(const [file,limit] of [[bin,128*1024*1024],[model,80*1024*1024]]){
    let st;try{st=await fs.lstat(file);}catch{throw fail("not_configured");}
    if(!st.isFile()||st.isSymbolicLink()||st.size<1||st.size>limit)throw fail("not_configured");
   }
   tmp=await fs.mkdtemp(path.join(tempRoot,"runner-stt-"));await fs.chmod(tmp,0o700);
   const input=path.join(tmp,"input.ogg"),wav=path.join(tmp,"input.wav"),output=path.join(tmp,"transcript");
   await fs.writeFile(input,bytes,{mode:0o600,flag:"wx"});
   await execute("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","file,pipe","-f","ogg","-i",input,"-map","0:a:0","-t","60","-ac","1","-ar","16000","-c:a","pcm_s16le",wav],{cwd:tmp,timeoutMs:15000});
   const wavStat=await fs.lstat(wav);
   if(!wavStat.isFile()||wavStat.size<44||wavStat.size>2000000)throw fail("audio_limit");
   await execute(bin,["-m",model,"-f",wav,"-l","pt","-t","1","-nt","-otxt","-of",output],{cwd:tmp,timeoutMs:90000});
   const st=await fs.lstat(output+".txt");
   if(!st.isFile()||st.isSymbolicLink()||st.size>32768)throw fail("audio_limit");
   const text=(await fs.readFile(output+".txt","utf8")).trim();
   if(!text)throw fail("audio_empty");return text.slice(0,4000);
  }finally{try{if(tmp)await fs.rm(tmp,{recursive:true,force:true});}finally{busy=false;}}
 };
}
module.exports={createTranscriber,transcribe:createTranscriber()};
