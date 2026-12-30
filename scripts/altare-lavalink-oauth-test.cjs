"use strict";
// Standalone, opt-in panel validation. Does not change the existing bot,
// portable server configuration, WhatsApp credentials or production release.
const fs=require("node:fs"),fsp=require("node:fs/promises");
const path=require("node:path"),{pathToFileURL}=require("node:url");
const {spawn,spawnSync}=require("node:child_process");
const {createHash}=require("node:crypto");
const {createInterface}=require("node:readline");
const {setTimeout:sleep}=require("node:timers/promises");
const root=path.join(__dirname,"runner-lavalink-runtime");
const server=path.join(root,"lavalink-4.3.0");
const java=path.join(root,"temurin-21.0.13.1","bin","java");
const jar=path.join(server,"Lavalink.jar");
const clientDir=path.join(root,"client");
const log=value=>console.log("[LAVALINK PROFILE] "+value);
const fail=code=>Object.assign(Error(code),{code});
const safeEnv=Object.fromEntries(["PATH","HOME","LANG","LC_ALL","TMPDIR"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
const YAML="server:\n  port: ${LAVALINK_PORT:2333}\n  address: 127.0.0.1\n  http2:\n    enabled: false\nlavalink:\n  plugins:\n    - dependency: \"dev.lavalink.youtube:youtube-plugin:1.18.2\"\n      repository: \"https://maven.lavalink.dev/releases\"\n      snapshot: false\n  server:\n    password: \"${LAVALINK_PASSWORD}\"\n    sources:\n      youtube: false\n      bandcamp: false\n      soundcloud: false\n      twitch: false\n      vimeo: false\n      http: false\n      local: false\n    bufferDurationMs: 400\n    frameBufferDurationMs: 5000\n    opusEncodingQuality: 10\n    resamplingQuality: HIGH\n    youtubePlaylistLoadLimit: 10\nplugins:\n  youtube:\n    enabled: true\n    allowSearch: true\n    allowDirectVideoIds: true\n    allowDirectPlaylistIds: false\n    clients:\n      - WEB\n      - MUSIC\n      - TV\n    oauth:\n      enabled: true\n      refreshToken: \"${YOUTUBE_REFRESH_TOKEN:}\"\n      skipInitialization: true\nlogging:\n  level:\n    root: INFO\n  request:\n    enabled: false\n";
function dockerStatus(){
 const r=spawnSync("docker",["version","--format","{{.Server.Version}}"],{env:safeEnv,encoding:"utf8",timeout:5000,maxBuffer:65536});
 if(r.error?.code==="ENOENT")return "NOT_INSTALLED";
 if(r.status!==0)return "DAEMON_UNAVAILABLE";
 return /^\d+\.\d+\.\d+/.test(String(r.stdout||"").trim())?"AVAILABLE":"UNKNOWN";
}
async function privateFile(file,max){
 const fd=await fsp.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const st=await fd.stat();
  if(!st.isFile()||st.size<1||st.size>max||(st.mode&0o077)!==0)throw fail("PRIVATE_FILE_PERMISSIONS");
  return (await fd.readFile("utf8")).trim();
 }finally{await fd.close();}
}
async function verifyJar(){
 const st=await fsp.lstat(jar);
 if(!st.isFile()||st.isSymbolicLink()||st.size!==96253117)throw fail("JAR_INVALID");
 const h=createHash("sha256");for await(const chunk of fs.createReadStream(jar))h.update(chunk);
 if(h.digest("hex")!=="bb1f0deb2439fa61d13fd7ac2eaf30ce4efa1f4d8cc622d5cacebdae019219ca")throw fail("JAR_INVALID");
}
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
    const host = env.LAVALINK_HOST || "127.0.0.1";
    const secure = env.LAVALINK_SECURE === "true";
    const port = Number(env.LAVALINK_PORT || (secure ? 443 : 2333));
    const password = env.LAVALINK_PASSWORD;
    const ws = env.LAVALINK_WEBSOCKET === "true";
    const clientId = env.LAVALINK_CLIENT_ID;
    // Cleartext authentication is permitted only over loopback.
    if (!/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?)$/.test(host) ||
        (!secure && !["127.0.0.1","localhost"].includes(host)) ||
        (secure && port !== 443) ||
        !Number.isInteger(port) || port < 1 || port > 65535 ||
        (ws && !/^[0-9]{17,20}$/.test(clientId || "")) ||
        typeof password !== "string" || !password.trim() || /[\r\n]/.test(password)) {
        throw fail("PLAY_LAVALINK_CONFIG");
    }
    return { host, secure, port, password, ws, clientId, base: (secure ? "https://" : "http://") + host + ":" + port };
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
            nodes: [{id:"runner-rest",host:c.host,port:c.port,authorization:c.password,secure:c.secure}],
            sendToShard: () => {}
        });
        const node = manager.nodeManager.nodes.get("runner-rest");
        if (typeof node?.rawRequest !== "function") throw Error("SDK");
        // REST does not depend on Discord voice or an active WS session.
        // Optional WS is for status/control-plane events only.
        if (c.ws) {
            manager.nodeManager.on("error", () => console.warn("[LAVALINK] WS_ERROR"));
            manager.nodeManager.on("connect", () => console.log("[LAVALINK] WS_CONNECTED"));
            void manager.init({id:c.clientId,username:"WhatsApp Audio Engine"}).catch(()=>console.warn("[LAVALINK] WS_INIT_FAILED"));
        }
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
        const key = JSON.stringify([c.host,c.port,c.secure,c.password,c.ws,c.clientId,env.LAVALINK_CLIENT_DIR]);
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
function oauthEvent(line){
 const s=String(line).slice(0,16384);
 if(/YouTube access token refreshed successfully/.test(s))return "REFRESH_OK";
 if(/Refreshing YouTube access token failed|invalid_grant|invalid_client|invalid_token|unauthorized_client/i.test(s))return "REFRESH_FAILED";
 if(/OAUTH INTEGRATION: To give youtube-source access/i.test(s))return "UNEXPECTED_ENROLLMENT";
 if(/SSLHandshakeException|PKIX path building failed/i.test(s))return "TLS_ERROR";
 if(/UnknownHostException|SocketTimeoutException|ConnectException/i.test(s))return "NETWORK_ERROR";
 return null;
}
async function withServer(password,token,config,callback){
 const child=spawn(java,["-Xms128M","-Xmx512M","-jar",jar,
 "--spring.config.additional-location="+pathToFileURL(config).href,
 "--logging.level.dev.lavalink.youtube.http.YoutubeOauth2Handler=INFO",
 "--logging.level.root=INFO", "--logging.file.name="],
 {cwd:server,env:{...safeEnv,LAVALINK_PORT:"2333",LAVALINK_PASSWORD:password,YOUTUBE_REFRESH_TOKEN:token},
 stdio:["ignore","pipe","pipe"]});
 let closed=false,spawnFailed=false;
 const done=new Promise(resolve=>child.once("close",()=>{closed=true;resolve();}));
 child.on("error",()=>{spawnFailed=true;});
 // Only emit fixed status labels, never copy upstream log text.
 const events=new Set();
 const readers=[child.stdout,child.stderr].map(stream=>createInterface({input:stream,crlfDelay:Infinity}));
 for(const reader of readers)reader.on("line",line=>{
  const event=oauthEvent(line);
  if(event&&!events.has(event)){events.add(event);log("OAUTH_EVENT="+event);}
 });
 try{
  const until=Date.now()+120000;
  while(Date.now()<until){
   if(closed||spawnFailed)throw fail("SERVER_START_FAILED");
   let info;
   try{
    const r=await fetch("http://127.0.0.1:2333/v4/info",{headers:{Authorization:password},
      redirect:"error",signal:AbortSignal.timeout(2500)});
    if(r.ok)info=await r.json();else await r.body?.cancel();
   }catch{}
   if(info){
    if(info.version?.semver!=="4.3.0"||!info.plugins?.some(p=>p.name==="youtube-plugin"&&p.version==="1.18.2"))throw fail("SERVER_VERSION_MISMATCH");
    log("REST_OK VERSION=4.3.0");log("PLUGIN_OK VERSION=1.18.2");
    // This is an authentication-only diagnostic. Do not retry media resolution
    // after an upstream denial or select alternate clients to evade restrictions.
    await sleep(500);
    if(events.has("UNEXPECTED_ENROLLMENT"))throw fail("UNEXPECTED_ENROLLMENT");
    if(events.has("REFRESH_FAILED"))throw fail("OAUTH_REFRESH_FAILED");
    if(!events.has("REFRESH_OK"))throw fail("OAUTH_REFRESH_UNCONFIRMED");
    log("OAUTH_REFRESH_CONFIRMED");
    await callback();return;
   }
   await sleep(1200);
  }
  throw fail("SERVER_READY_TIMEOUT");
 }finally{
  if(!closed&&!spawnFailed){child.kill("SIGTERM");await Promise.race([done,sleep(8000)]);if(!closed){child.kill("SIGKILL");await done;}}
  for(const reader of readers)reader.close();
  log("SERVER_STOPPED");
 }
}
async function main(){
 log("START");
 log("DOCKER="+dockerStatus());
 const j=spawnSync(java,["-version"],{env:safeEnv,encoding:"utf8",timeout:5000});
 if(j.status!==0||!/version "21\./.test(String(j.stderr||"")+String(j.stdout||"")))throw fail("JAVA_NOT_READY");
 await verifyJar();
 const sdk=JSON.parse(await fsp.readFile(path.join(clientDir,"node_modules","lavalink-client","package.json"),"utf8"));
 if(sdk.version!=="2.10.0")throw fail("CLIENT_NOT_READY");
 log("PORTABLE_RUNTIME_OK");
 // Accept only a credential already obtained through a permitted authorization flow.
 // Never initiate authorization, prompt for a password, or generate tokens.
 let token=String(process.env.YOUTUBE_REFRESH_TOKEN||"").trim();
 const credentialFile=path.join(server,".youtube-refresh-token");
 if(!token&&fs.existsSync(credentialFile))token=await privateFile(credentialFile,4096);
 if(!token){log("RESULT=OAUTH_TOKEN_NOT_CONFIGURED");log("END");return;}
 if(token.length<16||token.length>4096||/\s/.test(token))throw fail("OAUTH_TOKEN_INVALID");

 const password=await privateFile(path.join(server,".lavalink-password"),128);
 if(!/^[a-f0-9]{64}$/.test(password))throw fail("PASSWORD_FILE_INVALID");
 const lock=path.join(root,"setup.lock");
 const fd=await fsp.open(lock,"wx",0o600);
 let temp;
 try{
  temp=await fsp.mkdtemp(path.join(root,"oauth-profile-"));
  const cfg=path.join(temp,"application.yml");
  await fsp.writeFile(cfg,YAML,{mode:0o600,flag:"wx"});
  log("OAUTH_PROFILE_CONFIGURED");
  await withServer(password,token,cfg,async()=>{log("MEDIA_REQUEST=SKIPPED");});
  log("RESULT=AUTHENTICATION_CONFIRMED");log("END");
 }finally{if(temp)await fsp.rm(temp,{recursive:true,force:true});await fd.close();await fsp.rm(lock,{force:true});}
}
if(require.main===module)main().catch(e=>{
 const safe=v=>typeof v==="string"&&/^[A-Z_0-9]{1,60}$/.test(v)?v:"UNKNOWN";
 log("RESULT=FAILED CODE="+safe(e.code)+" PHASE="+safe(String(e.localPhase||"").toUpperCase())+" PROVIDER="+safe(e.providerCode));
 process.exitCode=1;
});

module.exports={oauthEvent};
