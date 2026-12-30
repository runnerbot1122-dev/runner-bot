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
const log=(s)=>console.log("[LAVALINK TEST] "+s);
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
async function smoke(java,jar,password,onReady){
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
     try { await onReady(); } catch(e) { throw Object.assign(e instanceof Error?e:Error("TEST_FAILED"), { readinessTest:true }); }
     return;
    }
   }catch(e){if(e.readinessTest||["SERVER_START_FAILED","SERVER_VERSION_MISMATCH","YOUTUBE_PLUGIN_NOT_READY"].includes(e.code))throw e;}
   await sleep(1500);
  }
  fail("SERVER_READY_TIMEOUT");
 }finally{
  if(!closed&&!spawnFailed){child.kill("SIGTERM");await Promise.race([done,sleep(8000)]);if(!closed){child.kill("SIGKILL");await done;}}
 }
}

const clientDir=path.join(root,"client");
function loadMedia(){
 const module={exports:{}};
 (function(module,exports,require){
"use strict";
const fs = require("node:fs/promises");
const { createWriteStream } = require("node:fs");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const path = require("node:path");
const os = require("node:os");
const exec = promisify(execFile);
const ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_INPUT = 24 * 1024 * 1024;
const MAX_OUTPUT = 12 * 1024 * 1024;
const MAX_DURATION = 600000;
const fail = (code, status) => Object.assign(Error(code), { code, ...(status ? { status } : {}) });
const watch = id => "https://www.youtube.com/watch?v=" + id;
const safeText = (v, n) => String(v || "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0,n);

function config(env) {
    const port = Number(env.LAVALINK_PORT || 2333);
    const password = env.LAVALINK_PASSWORD;
    // Intentionally loopback-only: never expose the authenticated media API.
    if (!Number.isInteger(port) || port < 1 || port > 65535 ||
        typeof password !== "string" || !password.trim() || /[\r\n]/.test(password)) {
        throw fail("PLAY_LAVALINK_CONFIG");
    }
    return { port, password, base: "http://127.0.0.1:" + port };
}
function videoId(value) {
    if (typeof value !== "string") return null;
    if (ID.test(value)) return value;
    try {
        const u = new URL(value);
        if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
        const id = u.hostname === "youtu.be" ? u.pathname.slice(1) :
            ["youtube.com","www.youtube.com","m.youtube.com"].includes(u.hostname) && u.pathname === "/watch" ? u.searchParams.get("v") : null;
        return ID.test(id || "") ? id : null;
    } catch { return null; }
}
function normalize(info) {
    if (!info || info.sourceName !== "youtube" || !ID.test(info.identifier || "") ||
        info.isStream || !Number.isFinite(info.length) || info.length <= 0 || info.length > MAX_DURATION) return null;
    const id = info.identifier;
    return { videoId: id, link: watch(id), title: safeText(info.title,200) || "Áudio",
        artist: safeText(info.author,120), duration_ms: info.length,
        thumbnailUrl: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" };
}
function classifyProvider(data) {
    const detail = [data?.message, data?.cause, data?.causeStackTrace]
        .filter(v => typeof v === "string").join(" ").slice(0,8192);
    if (/sign in to confirm.*not a bot|not a bot|bot.check|bot detection/i.test(detail)) return "BOT_CHECK";
    if (/age.restrict|confirm your age/i.test(detail)) return "AGE_RESTRICTED";
    if (/private video|video is private/i.test(detail)) return "PRIVATE";
    if (/members.only|members only/i.test(detail)) return "MEMBERS_ONLY";
    if (/not available in your country|region.block/i.test(detail)) return "REGION_BLOCKED";
    if (/rate.limit|too many requests|\b429\b/i.test(detail)) return "RATE_LIMITED";
    if (/signature|cipher|player script/i.test(detail)) return "PLAYER_SOLVE_FAILED";
    if (/login.required|requires login|sign in|authentication/i.test(detail)) return "AUTH_FAILED";
    if (/video player configuration error|player configuration/i.test(detail)) return "PLAYER_CONFIG_ERROR";
    if (/no supported audio streams|no supported formats|no formats/i.test(detail)) return "NO_FORMAT";
    if (/all clients failed/i.test(detail)) return "ALL_CLIENTS_FAILED";
    if (/video (?:is )?(?:unavailable|not found|removed|deleted)|video (?:has been|was) (?:removed|deleted)/i.test(detail)) return "NOT_FOUND";
    return "UNKNOWN";
}
function parseTracks(result) {
    if (result?.loadType === "empty") return [];
    if (result?.loadType === "track") return [result.data];
    if (result?.loadType === "search" && Array.isArray(result.data)) return result.data;
    const e = fail("PLAY_LAVALINK_SEARCH");
    e.loadType = result?.loadType === "error" ? "error" : result?.loadType === "playlist" ? "playlist" : "unexpected";
    e.providerCode = classifyProvider(result?.data);
    const data=result?.data;
    e.providerSeverity = ["COMMON","SUSPICIOUS","FAULT"].includes(data?.severity) ? data.severity : "UNKNOWN";
    // Report known message templates only; arbitrary provider strings may contain credentials.
    const known = [
        [/this video cannot be loaded/i,"VIDEO_CANNOT_BE_LOADED"],
        [/all clients failed/i,"ALL_CLIENTS_FAILED"],
        [/video player configuration error/i,"PLAYER_CONFIG_ERROR"],
        [/video (?:is )?unavailable/i,"VIDEO_UNAVAILABLE"],
        [/video not found/i,"VIDEO_NOT_FOUND"],
        [/sign in to confirm.*not a bot/i,"BOT_CHECK"],
        [/requires login/i,"REQUIRES_LOGIN"],
        [/no supported audio streams/i,"NO_AUDIO_STREAMS"],
        [/invalid status code/i,"INVALID_UPSTREAM_STATUS"]
    ];
    const message = String(data?.message || "").slice(0,1024);
    const cause = String(data?.cause || "").slice(0,2048);
    const identify = value => known.find(([pattern])=>pattern.test(value))?.[1] || "OTHER";
    e.providerMessage = identify(message);
    e.providerCause = identify(cause);
    throw e;
}
function bounded(max) {
    let total = 0;
    return new Transform({transform(chunk, _, cb) {
        total += chunk.length;
        cb(total > max ? fail("PLAY_INPUT_TOO_LARGE") : null, chunk);
    }});
}
function createNode(c, env) {
    try {
        // Install the SDK in a persistent directory outside the frozen Gitplog checkout.
        const dir = env.LAVALINK_CLIENT_DIR;
        const { LavalinkManager } = dir
            ? require(path.join(path.resolve(dir), "node_modules", "lavalink-client"))
            : require("lavalink-client");
        const manager = new LavalinkManager({
            nodes: [{id:"runner-rest",host:"127.0.0.1",port:c.port,authorization:c.password,secure:false}],
            sendToShard: () => {}
        });
        const node = manager.nodeManager.nodes.get("runner-rest");
        if (typeof node?.rawRequest !== "function") throw Error("SDK");
        return node;
    } catch { throw fail("PLAY_LAVALINK_CONFIG"); }
}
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
function createLavalinkMedia({env=process.env, nodeFactory=createNode, fetcher=fetch, convert=convertOpus}={}) {
    let node, nodeKey, searching = false, downloading = false;
    async function load(query) {
        const c = config(env);
        const key = JSON.stringify([c.port,c.password,env.LAVALINK_CLIENT_DIR]);
        if (!node || nodeKey !== key) { node = nodeFactory(c,env); nodeKey = key; }
        const direct = videoId(query);
        const identifier = direct ? watch(direct) : "ytsearch:" + query;
        const signal = AbortSignal.timeout(15000);
        try {
            const { response } = await node.rawRequest("/loadtracks?identifier=" + encodeURIComponent(identifier),
                options => { options.signal=signal; options.redirect="error"; });
            if (!response.ok) { await response.body?.cancel(); throw fail("PLAY_LAVALINK_SEARCH",response.status); }
            const items = parseTracks(await response.json()).map(t=>normalize(t?.info)).filter(Boolean);
            return direct ? items.filter(t=>t.videoId===direct) : items;
        } catch(e) {
            const error = e?.code?.startsWith("PLAY_") ? e : fail(signal.aborted ? "PLAY_LOCAL_TIMEOUT" : "PLAY_LAVALINK_SEARCH");
            error.localPhase = "metadata";
            error.lookupType = direct ? "direct" : "search";
            throw error;
        }
    }
    async function searchTracks(query) {
        if (typeof query !== "string" || !query.trim() || query.length > 200) throw fail("PLAY_QUERY_TOO_LONG");
        if (searching) throw fail("PLAY_BUSY");
        searching=true;
        try { return await load(query.trim()); } finally { searching=false; }
    }
    async function downloadTrack(link) {
        const id = videoId(link);
        if (!id) throw fail("PLAY_INVALID_VIDEO");
        if (downloading) throw fail("PLAY_BUSY");
        downloading=true;
        let dir, body, phase="metadata";
        const signal=AbortSignal.timeout(120000);
        try {
            const c=config(env), tracks=await load(id), track=tracks[0];
            if (!track) throw fail("PLAY_INVALID_VIDEO");
            dir=await fs.mkdtemp(path.join(os.tmpdir(),"runner-lavalink-"));
            const input=path.join(dir,"input.media"), output=path.join(dir,"output.ogg");
            phase="stream";
            const res=await fetcher(c.base+"/youtube/stream/"+id,{headers:{Authorization:c.password},redirect:"error",signal});
            body=res.body;
            if (!res.ok || !body) throw fail("PLAY_LAVALINK_STREAM",res.status);
            const mime=(res.headers.get("content-type")||"").toLowerCase();
            const length=Number(res.headers.get("content-length"));
            if (!/^(audio\/|video\/|application\/octet-stream)/.test(mime)) throw fail("PLAY_LAVALINK_STREAM");
            if (length>MAX_INPUT) throw fail("PLAY_INPUT_TOO_LARGE");
            await pipeline(Readable.fromWeb(body),bounded(MAX_INPUT),createWriteStream(input,{flags:"wx",mode:0o600}),{signal});
            phase="conversion";
            await convert(input,output,signal,track.duration_ms);
            const st=await fs.stat(output);
            if (!st.isFile() || st.size<1 || st.size>=MAX_OUTPUT) throw fail("PLAY_MP3_INVALID");
            const buffer=await fs.readFile(output);
            if (buffer.subarray(0,4).toString()!=="OggS") throw fail("PLAY_LAVALINK_CONVERSION");
            return {...track,buffer,format:"ogg",mimetype:"audio/ogg; codecs=opus",
                fileName:(track.title.replace(/[\\/:*?"<>|]/g,"_").slice(0,90)||"audio")+".ogg"};
        } catch(e) {
            const error = e?.code?.startsWith("PLAY_") ? e : fail(signal.aborted?"PLAY_LOCAL_TIMEOUT":phase==="conversion"?"PLAY_LAVALINK_CONVERSION":"PLAY_LAVALINK_STREAM");
            error.localPhase = error.localPhase || phase;
            throw error;
        } finally {
            if (body && !body.locked) await body.cancel().catch(()=>{});
            try { if(dir) await fs.rm(dir,{recursive:true,force:true}); } finally { downloading=false; }
        }
    }
    return {searchTracks,downloadTrack};
}
module.exports={createLavalinkMedia,lavalinkMedia:createLavalinkMedia(),convertOpus};

 })(module,module.exports,require);
 return module.exports;
}
function installClient(){
 mkdir(clientDir);
 const pkg=path.join(clientDir,"package.json"),lock=path.join(clientDir,"package-lock.json");
 const manifest={name:"runner-lavalink-client",version:"1.0.0",private:true,dependencies:{"lavalink-client":"2.10.0"}};
 if(!fs.existsSync(pkg))fs.writeFileSync(pkg,JSON.stringify(manifest,null,2)+"\n",{mode:0o600,flag:"wx"});
 else {
  const p=JSON.parse(fs.readFileSync(pkg,"utf8"));
  if(p.name!==manifest.name||Object.keys(p.dependencies||{}).length!==1||p.dependencies["lavalink-client"]!=="2.10.0"||p.scripts||p.devDependencies)fail("CLIENT_MANIFEST_MISMATCH");
 }
 const args=fs.existsSync(lock)?["ci"]:["install"];
 const npm=spawnSync("npm",[...args,"--prefix",clientDir,"--ignore-scripts","--no-audit","--no-fund","--registry=https://registry.npmjs.org/"],{env:safeEnv,encoding:"utf8",timeout:180000,maxBuffer:1024*1024});
 if(npm.status!==0)fail(npm.error?.code==="ETIMEDOUT"?"CLIENT_INSTALL_TIMEOUT":"CLIENT_INSTALL_FAILED");
 const installed=JSON.parse(fs.readFileSync(path.join(clientDir,"node_modules","lavalink-client","package.json"),"utf8"));
 if(installed.version!=="2.10.0")fail("CLIENT_VERSION_MISMATCH");
 log("CLIENT_OK VERSION=2.10.0");
}
async function verifyMedia(password){
 const {createLavalinkMedia,convertOpus}=loadMedia();
 const env={LAVALINK_PORT:"2333",LAVALINK_PASSWORD:password,LAVALINK_CLIENT_DIR:clientDir};
 const media=createLavalinkMedia({env});
 const scratch=await fsp.mkdtemp(path.join(root,"opus-test-"));
 try{
  const input=path.join(scratch,"synthetic.wav"),output=path.join(scratch,"synthetic.ogg");
  const wav=check("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=2","-c:a","pcm_s16le",input]);
  if(!wav.ok)fail("SYNTHETIC_INPUT_FAILED");
  await convertOpus(input,output,AbortSignal.timeout(15000),2000);
  log("OPUS_CONVERSION_OK");
 }finally{await fsp.rm(scratch,{recursive:true,force:true});}
 // Metadata-only search; no automatic download of an arbitrary search result.
 const tracks=await media.searchTracks("NASA Apollo 11 audio");
 if(!tracks.length)fail("SEARCH_EMPTY");
 log("SEARCH_OK RESULTS="+tracks.length);
 const fixture=path.join(root,"authorized-video-id.txt");
 if(!fs.existsSync(fixture)){log("STREAM_TEST=SKIPPED_NO_AUTHORIZED_FIXTURE");return false;}
 const st=await fsp.lstat(fixture);
 if(!st.isFile()||st.isSymbolicLink()||st.size>64)fail("FIXTURE_INVALID");
 const id=(await fsp.readFile(fixture,"utf8")).trim();
 if(!/^[A-Za-z0-9_-]{11}$/.test(id))fail("FIXTURE_INVALID");
 log("DIRECT_LOOKUP_START");
 let audio;
 try {
  audio=await media.downloadTrack("https://www.youtube.com/watch?v="+id);
 }catch(e){
  if(e.localPhase==="metadata"&&e.providerCode!=="BOT_CHECK"&&e.providerCode!=="AUTH_FAILED"&&e.providerCode!=="RATE_LIMITED"){
   // One metadata-only control, never download a different result.
   const control=tracks.find(t=>t.videoId!==id);
   if(control){
    try{
     const found=await media.searchTracks(control.link);
     log("CONTROL_DIRECT="+(found.length?"OK":"EMPTY"));
    }catch(c){
     const p=typeof c.providerCode==="string"&&/^[A-Z_]{1,40}$/.test(c.providerCode)?c.providerCode:"UNKNOWN";
     log("CONTROL_DIRECT=FAILED PROVIDER="+p);
    }
   }else log("CONTROL_DIRECT=SKIPPED");
  }
  throw e;
 }
 log("STREAM_OK FORMAT="+audio.format+" BYTES="+audio.buffer.length);
 return true;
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
  installClient();
  log("STARTING_SERVER_SMOKE");
  let streamed=false;
  await smoke(java,jar,password,async()=>{streamed=await verifyMedia(password);});
  log("RESULT="+(streamed?"STREAM_READY":"SEARCH_AND_OPUS_READY"));log("SERVER_STOPPED_AFTER_TEST");log("END");
 }finally{await fd.close();await fsp.rm(lock,{force:true});}
}
if(require.main===module)main().catch(e=>{
 const safe=(v,pattern,fallback)=>typeof v==="string"&&pattern.test(v)?v:fallback;
 const phase=safe(e.localPhase,/^(metadata|stream|conversion|output)$/,"unknown");
 const lookup=safe(e.lookupType,/^(direct|search)$/,"unknown");
 const type=safe(e.loadType,/^(error|playlist|unexpected)$/,"unknown");
 const provider=safe(e.providerCode,/^[A-Z_]{1,40}$/,"UNKNOWN");
 const http=Number.isInteger(e.status)&&e.status>=100&&e.status<=599?e.status:"unknown";
 log("DETAIL PHASE="+phase+" LOOKUP="+lookup+" HTTP="+http+" LOAD_TYPE="+type+" PROVIDER="+provider);
 log("EXCEPTION SEVERITY="+safe(e.providerSeverity,/^(COMMON|SUSPICIOUS|FAULT)$/,"UNKNOWN")+" MESSAGE="+safe(e.providerMessage,/^[A-Z_]{1,50}$/,"OTHER")+" CAUSE="+safe(e.providerCause,/^[A-Z_]{1,50}$/,"OTHER"));
 log("RESULT=FAILED CODE="+safe(e.code,/^[A-Z0-9_]{1,60}$/,"SETUP_FAILED"));process.exitCode=1;
});
