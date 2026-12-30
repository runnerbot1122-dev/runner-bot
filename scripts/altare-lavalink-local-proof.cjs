"use strict";
// Isolated local-file proof, without YouTube access or WhatsApp credentials.
const fs=require("node:fs/promises"),{createReadStream,constants}=require("node:fs");
const path=require("node:path"),{pathToFileURL}=require("node:url");
const {spawn,execFile}=require("node:child_process"),{promisify}=require("node:util");
const {createHash}=require("node:crypto"),{setTimeout:sleep}=require("node:timers/promises");
const net=require("node:net");
const exec=promisify(execFile);
const root=path.join(__dirname,"runner-lavalink-runtime"),server=path.join(root,"lavalink-4.3.0");
const java=path.join(root,"temurin-21.0.13.1","bin","java"),jar=path.join(server,"Lavalink.jar");
const client=path.join(root,"client","node_modules","lavalink-client");
const log=s=>console.log("[LAVALINK LOCAL] "+s);
const fail=code=>Object.assign(Error(code),{code});
const MAX_OUTPUT=12*1024*1024;
const YAML="server:\n  port: 2333\n  address: 127.0.0.1\nlavalink:\n  server:\n    password: \"${LAVALINK_PASSWORD}\"\n    sources:\n      youtube: false\n      bandcamp: false\n      soundcloud: false\n      twitch: false\n      vimeo: false\n      http: false\n      local: true\nplugins:\n  youtube:\n    enabled: false\nlogging:\n  level:\n    root: WARN\n  request:\n    enabled: false\n";
async function convertOpus(input, output, signal, expectedMs) {
    try {
        await exec("ffmpeg", ["-nostdin","-hide_banner","-loglevel","error",
            "-protocol_whitelist","file,pipe","-threads","1","-i",input,
            "-map","0:a:0","-vn","-sn","-dn","-map_metadata","-1",
            "-c:a","libopus","-b:a","96k","-ar","48000","-ac","1","-threads","1",
            "-fs",String(MAX_OUTPUT),"-t","602","-f","ogg",output],
            {signal,timeout:45000,maxBuffer:65536});
        const st = await fs.stat(output);
        if (!st.isFile() || !st.size || st.size >= MAX_OUTPUT) throw Error("SIZE");
        const {stdout} = await exec("ffprobe", ["-v","error","-protocol_whitelist","file,pipe",
            "-select_streams","a:0","-show_entries","stream=codec_name:format=duration,format_name",
            "-of","json",output], {signal,timeout:5000,maxBuffer:65536});
        const p = JSON.parse(stdout), seconds = Number(p.format?.duration);
        if (p.streams?.[0]?.codec_name !== "opus" || p.format?.format_name !== "ogg" ||
            !Number.isFinite(seconds) || seconds <= 0 || seconds > 602 ||
            Math.abs(seconds - expectedMs / 1000) > Math.max(3, expectedMs / 1000 * 0.05)) throw Error("INVALID");
    } catch {
        throw fail(signal.aborted ? "PLAY_LOCAL_TIMEOUT" : "PLAY_LAVALINK_CONVERSION");
    }
}
async function portFree(){
 const socket=net.createServer();
 await new Promise((resolve,reject)=>{socket.once("error",()=>reject(fail("PORT_IN_USE")));socket.listen(2333,"127.0.0.1",resolve);});
 await new Promise(resolve=>socket.close(resolve));
}
async function password(){
 const fd=await fs.open(path.join(server,".lavalink-password"),constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const st=await fd.stat();
  if(!st.isFile()||st.size!==64||(st.mode&0o077)!==0)throw fail("PASSWORD_FILE_INVALID");
  const p=await fd.readFile("utf8");if(!/^[a-f0-9]{64}$/.test(p))throw fail("PASSWORD_FILE_INVALID");return p;
 }finally{await fd.close();}
}
async function verifyJar(){
 const st=await fs.lstat(jar);
 if(!st.isFile()||st.isSymbolicLink()||st.size!==96253117)throw fail("JAR_INVALID");
 const h=createHash("sha256");for await(const chunk of createReadStream(jar))h.update(chunk);
 if(h.digest("hex")!=="bb1f0deb2439fa61d13fd7ac2eaf30ce4efa1f4d8cc622d5cacebdae019219ca")throw fail("JAR_INVALID");
}
async function main(){
 log("START");
 await verifyJar();await portFree();
 const secret=await password();
 const {LavalinkManager}=require(client);
 const sdk=JSON.parse(await fs.readFile(path.join(client,"package.json"),"utf8"));
 if(sdk.version!=="2.10.0")throw fail("CLIENT_NOT_READY");
 const lock=path.join(root,"setup.lock"),fd=await fs.open(lock,"wx",0o600);
 let temp,child,closed=false,done;
 try{
  temp=await fs.mkdtemp(path.join(root,"local-proof-"));
  const input=path.join(temp,"fixture.wav"),output=path.join(temp,"fixture.ogg"),cfg=path.join(temp,"application.yml");
  await exec("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=2","-c:a","pcm_s16le",input],{timeout:15000});
  await fs.writeFile(cfg,YAML,{flag:"wx",mode:0o600});log("SYNTHETIC_FIXTURE_OK");
  // No account credentials are passed to this process.
  const env=Object.fromEntries(["PATH","HOME","LANG","LC_ALL","TMPDIR"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  child=spawn(java,["-Xms128M","-Xmx512M","-jar",jar,"--spring.config.additional-location="+pathToFileURL(cfg).href],
   {cwd:server,env:{...env,LAVALINK_PASSWORD:secret},stdio:["ignore","pipe","pipe"]});
  done=new Promise(resolve=>child.once("close",()=>{closed=true;resolve();}));
  child.on("error",()=>{closed=true;});
  child.stdout.resume();child.stderr.resume();
  const deadline=Date.now()+120000;
  let ready=false;
  while(Date.now()<deadline&&!closed){
   try{
    const res=await fetch("http://127.0.0.1:2333/v4/info",{headers:{Authorization:secret},redirect:"error",signal:AbortSignal.timeout(2000)});
    if(res.ok){const info=await res.json();if(info.version?.semver==="4.3.0"){ready=true;break;}}
    else await res.body?.cancel();
   }catch{}
   await sleep(1000);
  }
  if(!ready||closed)throw fail("SERVER_NOT_READY");
  log("REST_OK VERSION=4.3.0");
  const manager=new LavalinkManager({nodes:[{id:"local-proof",host:"127.0.0.1",port:2333,authorization:secret,secure:false}],sendToShard:()=>{}});
  const node=manager.nodeManager.nodes.get("local-proof");
  const {response}=await node.rawRequest("/loadtracks?identifier="+encodeURIComponent(input),opts=>{opts.signal=AbortSignal.timeout(15000);opts.redirect="error";});
  if(!response.ok){await response.body?.cancel();throw fail("LOCAL_METADATA_HTTP_ERROR");}
  const result=await response.json(),info=result.data?.info;
  if(result.loadType!=="track"||info?.sourceName!=="local"||!Number.isFinite(info.length)||Math.abs(info.length-2000)>250)throw fail("LOCAL_METADATA_INVALID");
  log("LAVALINK_LOCAL_METADATA_OK");
  // Lavalink has no generic raw-audio endpoint; the original fixture is read
  // directly from the shared local filesystem. This is not a YouTube stream.
  await convertOpus(input,output,AbortSignal.timeout(60000),info.length);
  const audio=await fs.readFile(output);
  if(audio.subarray(0,4).toString()!=="OggS")throw fail("OPUS_INVALID");
  log("OPUS_OK BYTES="+audio.length);
  log("RESULT=LOCAL_MEDIA_READY");log("WHATSAPP_SEND=NOT_TESTED");
 }finally{
  if(child&&!closed){child.kill("SIGTERM");await Promise.race([done,sleep(8000)]);if(!closed){child.kill("SIGKILL");await done;}}
  try{if(temp)await fs.rm(temp,{recursive:true,force:true});}finally{await fd.close();await fs.rm(lock,{force:true});}
  log("SERVER_STOPPED");
 }
 log("END");
}
if(require.main===module)main().catch(e=>{log("RESULT=FAILED CODE="+(typeof e.code==="string"&&/^[A-Z_0-9]{1,60}$/.test(e.code)?e.code:"LOCAL_PROOF_FAILED"));process.exitCode=1;});
