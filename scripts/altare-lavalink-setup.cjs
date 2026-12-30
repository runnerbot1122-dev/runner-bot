"use strict";
const fs=require("node:fs"),fsp=require("node:fs/promises"),path=require("node:path");
const {spawn,spawnSync}=require("node:child_process");
const {createHash,randomBytes}=require("node:crypto");
const {Readable,Transform}=require("node:stream");
const {pipeline}=require("node:stream/promises");
const {setTimeout:sleep}=require("node:timers/promises");
const ASSETS={
  "glibc": {
    "url": "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_linux_hotspot_21.0.13.1_2.tar.gz",
    "sha": "18f44fab9065217f3ba61d0eef8a7b5f3c3713aa7293001b0d4ac10ede3850f0",
    "size": 52190567
  },
  "musl": {
    "url": "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_alpine-linux_hotspot_21.0.13.1_2.tar.gz",
    "sha": "72835f41a468ae949fc058f8ec6a73d303ca3e5ea165621e08aacb36bb537bba",
    "size": 52334950
  },
  "jar": {
    "url": "https://github.com/lavalink-devs/Lavalink/releases/download/4.3.0/Lavalink.jar",
    "sha": "bb1f0deb2439fa61d13fd7ac2eaf30ce4efa1f4d8cc622d5cacebdae019219ca",
    "size": 96253117
  }
};
const YAML="server:\n  port: ${LAVALINK_PORT:2333}\n  address: 127.0.0.1\n  http2:\n    enabled: false\nlavalink:\n  plugins:\n    - dependency: \"dev.lavalink.youtube:youtube-plugin:1.18.2\"\n      repository: \"https://maven.lavalink.dev/releases\"\n      snapshot: false\n  server:\n    password: \"${LAVALINK_PASSWORD}\"\n    sources:\n      youtube: false\n      bandcamp: false\n      soundcloud: false\n      twitch: false\n      vimeo: false\n      http: false\n      local: false\n    bufferDurationMs: 400\n    frameBufferDurationMs: 5000\n    opusEncodingQuality: 10\n    resamplingQuality: HIGH\n    youtubePlaylistLoadLimit: 10\nplugins:\n  youtube:\n    enabled: true\n    allowSearch: true\n    allowDirectVideoIds: true\n    allowDirectPlaylistIds: false\n    oauth:\n      enabled: false\nlogging:\n  level:\n    root: INFO\n  request:\n    enabled: false\n";
const root=path.join(__dirname,"runner-lavalink-runtime");
const runtime=path.join(root,"temurin-21.0.13.1");
const server=path.join(root,"lavalink-4.3.0");
const log=(s)=>console.log("[LAVALINK SETUP] "+s);
const safeEnv=Object.fromEntries(["PATH","HOME","LANG","LC_ALL","TMPDIR"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
function fail(code){throw Object.assign(Error(code),{code});}
function mkdir(p){fs.mkdirSync(p,{mode:0o700,recursive:true});const st=fs.lstatSync(p);if(!st.isDirectory()||st.isSymbolicLink())fail("UNSAFE_DIRECTORY");}
function check(cmd,args){
 const r=spawnSync(cmd,args,{env:safeEnv,encoding:"utf8",timeout:10000,maxBuffer:1024*1024});
 return {ok:r.status===0,out:String(r.stdout||"")+"\n"+String(r.stderr||"")};
}
async function hash(file){
 const h=createHash("sha256");for await(const c of fs.createReadStream(file))h.update(c);return h.digest("hex");
}
async function matches(file,a){
 try{const st=await fsp.lstat(file);return st.isFile()&&!st.isSymbolicLink()&&st.size===a.size&&await hash(file)===a.sha;}catch{return false;}
}
async function download(a,file){
 if(await matches(file,a)){log("CACHE_VERIFIED "+path.basename(file));return;}
 const temp=file+"."+randomBytes(8).toString("hex")+".part";
 try{
  const signal=AbortSignal.timeout(180000);
  const res=await fetch(a.url,{signal});
  if(!res.ok||!res.body)fail("DOWNLOAD_HTTP_"+res.status);
  let n=0;
  const h=createHash("sha256");
  const limit=new Transform({transform(c,_,cb){n+=c.length;if(n>a.size)return cb(Error("SIZE_LIMIT"));h.update(c);cb(null,c);}});
  await pipeline(Readable.fromWeb(res.body),limit,fs.createWriteStream(temp,{flags:"wx",mode:0o600}),{signal});
  if(n!==a.size||h.digest("hex")!==a.sha)fail("SHA256_MISMATCH");
  await fsp.rename(temp,file);log("DOWNLOAD_VERIFIED "+path.basename(file));
 }finally{await fsp.rm(temp,{force:true});}
}
function libc(){
 if(process.report?.getReport()?.header?.glibcVersionRuntime)return "glibc";
 if(fs.existsSync("/lib/ld-musl-x86_64.so.1")||fs.existsSync("/usr/lib/ld-musl-x86_64.so.1"))return "musl";
 fail("LIBC_UNKNOWN");
}
async function installJava(kind){
 const archive=path.join(root,"temurin-"+kind+".tar.gz");
 await download(ASSETS[kind],archive);
 const java=path.join(runtime,"bin","java");
 if(fs.existsSync(runtime)){
  const st=fs.lstatSync(runtime);
  if(!st.isDirectory()||st.isSymbolicLink()||!check(java,["-version"]).ok)fail("EXISTING_RUNTIME_INVALID");
  log("JAVA_CACHE_OK");return java;
 }
 const stage=await fsp.mkdtemp(path.join(root,"java-stage-"));
 try{
  const r=spawnSync("tar",["-xzf",archive,"--strip-components=1","-C",stage],
    {env:safeEnv,timeout:120000,stdio:"ignore"});
  if(r.status!==0)fail("TAR_FAILED");
  const j=check(path.join(stage,"bin","java"),["-version"]);
  if(!j.ok||!/version "21\./.test(j.out))fail("JAVA_EXEC_FAILED");
  await fsp.rename(stage,runtime);log("JAVA_21_OK");return java;
 }finally{await fsp.rm(stage,{recursive:true,force:true});}
}
async function secret(){
 const p=path.join(server,".lavalink-password");
 try{await fsp.writeFile(p,randomBytes(32).toString("hex"),{mode:0o600,flag:"wx"});}
 catch(e){if(e.code!=="EEXIST")throw e;}
 const st=await fsp.lstat(p);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0)fail("PASSWORD_FILE_INVALID");
 const v=await fsp.readFile(p,"utf8");
 if(!/^[a-f0-9]{64}$/.test(v))fail("PASSWORD_FILE_INVALID");
 return v;
}
async function smoke(java,jar,password){
 // Never stop a process that was not created by this script.
 const child=spawn(java,["-Xms128M","-Xmx512M","-jar",jar],
  {cwd:server,env:{...safeEnv,LAVALINK_PORT:"2333",LAVALINK_PASSWORD:password},stdio:["ignore","pipe","pipe"]});
 let closed=false,spawnFailed=false,diagnostic="";
 const done=new Promise(r=>child.once("close",()=>{closed=true;r();}));
 child.on("error",()=>{spawnFailed=true;});
 for(const stream of [child.stdout,child.stderr])stream.on("data",c=>{
  // Keep logs local to the process; never print arbitrary upstream output.
  diagnostic=(diagnostic+c.toString()).slice(-8192);
 });
 try{
  const deadline=Date.now()+150000;
  while(Date.now()<deadline){
   if(closed||spawnFailed){
    if(/address already in use|port 2333.*in use/i.test(diagnostic))fail("PORT_IN_USE");
    if(/plugin|maven/i.test(diagnostic))fail("SERVER_PLUGIN_START_FAILED");
    fail("SERVER_START_FAILED");
   }
   try{
    const r=await fetch("http://127.0.0.1:2333/v4/info",{headers:{Authorization:password},redirect:"error",signal:AbortSignal.timeout(2500)});
    if(r.ok){
     const info=await r.json();
     if(closed||spawnFailed)fail("SERVER_START_FAILED");
     if(info.version?.semver!=="4.3.0")fail("SERVER_VERSION_MISMATCH");
     if(!info.plugins?.some(p=>p.name==="youtube-plugin"&&p.version==="1.18.2"))fail("YOUTUBE_PLUGIN_NOT_READY");
     log("REST_OK VERSION=4.3.0");log("YOUTUBE_PLUGIN_OK VERSION=1.18.2");
     return;
    }
   }catch(e){if(["SERVER_START_FAILED","SERVER_VERSION_MISMATCH","YOUTUBE_PLUGIN_NOT_READY"].includes(e.code))throw e;}
   await sleep(1500);
  }
  fail("SERVER_READY_TIMEOUT");
 }finally{
  if(!closed&&!spawnFailed){child.kill("SIGTERM");await Promise.race([done,sleep(8000)]);if(!closed){child.kill("SIGKILL");await done;}}
 }
}
async function main(){
 log("START");
 if(process.platform!=="linux"||process.arch!=="x64")fail("PLATFORM_UNSUPPORTED");
 const kind=libc();log("LIBC="+kind);
 if(!check("tar",["--version"]).ok&&!check("tar",["--help"]).ok)fail("TAR_UNAVAILABLE");
 mkdir(root);mkdir(server);
 const disk=fs.statfsSync(root);if(disk.bavail*disk.bsize<600*1024*1024)fail("DISK_SPACE_LOW");
 const lock=path.join(root,"setup.lock");
 let fd;try{fd=await fsp.open(lock,"wx",0o600);}catch(e){if(e.code==="EEXIST")fail("SETUP_LOCKED");throw e;}
 try{
  const java=await installJava(kind);
  const jar=path.join(server,"Lavalink.jar");
  await download(ASSETS.jar,jar);
  const cfg=path.join(server,"application.yml");
  try{await fsp.writeFile(cfg,YAML,{flag:"wx",mode:0o600});}catch(e){if(e.code!=="EEXIST")throw e;if(await fsp.readFile(cfg,"utf8")!==YAML)fail("CONFIG_MISMATCH");}
  const password=await secret();
  log("STARTING_SERVER_SMOKE");
  await smoke(java,jar,password);
  log("RESULT=RUNTIME_READY");log("SERVER_STOPPED_AFTER_TEST");log("END");
 }finally{await fd.close();await fsp.rm(lock,{force:true});}
}
if(require.main===module)main().catch(e=>{log("RESULT=FAILED CODE="+(/^[A-Z0-9_]{1,60}$/.test(e.code||"")?e.code:"SETUP_FAILED"));process.exitCode=1;});
