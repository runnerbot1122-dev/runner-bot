"use strict";
// Read-only capability probe for the Altare Node startup panel.
const {spawnSync}=require("node:child_process");
const net=require("node:net");
const os=require("node:os");
const fs=require("node:fs");
function check(bin,args){
  const r=spawnSync(bin,args,{encoding:"utf8",timeout:5000,maxBuffer:1024*1024,windowsHide:true});
  return {ok:r.status===0,output:String(r.stdout||"")+"\n"+String(r.stderr||""),
    reason:["ENOENT","EACCES","ETIMEDOUT","EPERM"].includes(r.error?.code)?r.error.code:r.status===0?"OK":"FAILED"};
}
async function portCheck(){
  const s=net.createServer();
  return new Promise(resolve=>{
    s.once("error",e=>resolve(e.code==="EADDRINUSE"?"IN_USE":e.code==="EACCES"?"DENIED":"FAILED"));
    s.listen(2333,"127.0.0.1",()=>s.close(()=>resolve("AVAILABLE")));
  });
}
async function main(){
  console.log("[LAVALINK CHECK] START");
  console.log("[LAVALINK CHECK] NODE="+process.version+" ARCH="+process.arch+" PLATFORM="+process.platform);
  const java=check("java",["-version"]);
  const match=java.output.match(/(?:openjdk|java) version "(\d+)(?:\.(\d+))?/i);
  const major=match?Number(match[1]==="1"?match[2]:match[1]):0;
  console.log("[LAVALINK CHECK] JAVA="+(java.ok?(major?"VERSION_"+major:"VERSION_UNKNOWN"):java.reason));
  const ff=check("ffmpeg",["-version"]),fp=check("ffprobe",["-version"]);
  const enc=ff.ok?check("ffmpeg",["-hide_banner","-encoders"]):{ok:false,output:""};
  const opus=enc.ok&&/\blibopus\b/.test(enc.output);
  console.log("[LAVALINK CHECK] FFMPEG="+ff.reason+" FFPROBE="+fp.reason+" LIBOPUS="+(opus?"YES":"NO"));
  const child=check(process.execPath,["-e","process.exit(0)"]);
  const port=await portCheck();
  console.log("[LAVALINK CHECK] CHILD_PROCESS="+child.reason+" PORT_2333="+port);
  console.log("[LAVALINK CHECK] OS_MEMORY_MIB="+Math.floor(os.totalmem()/1048576));
  try{
    const quota=fs.readFileSync("/sys/fs/cgroup/memory.max","utf8").trim();
    console.log("[LAVALINK CHECK] CGROUP_MEMORY_MIB="+(/^\d+$/.test(quota)?Math.floor(Number(quota)/1048576):"UNLIMITED_OR_UNKNOWN"));
  }catch{console.log("[LAVALINK CHECK] CGROUP_MEMORY_MIB=UNKNOWN");}
  const ready=java.ok&&major>=17&&ff.ok&&fp.ok&&opus&&child.ok&&port==="AVAILABLE";
  console.log("[LAVALINK CHECK] RESULT="+(ready?"LOCAL_PREREQUISITES_OK":"REVIEW_REQUIRED"));
  console.log("[LAVALINK CHECK] END");
}
main().catch(()=>{console.error("[LAVALINK CHECK] PROBE_FAILED");process.exitCode=1;});
