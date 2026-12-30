"use strict";
// Interactive, local-only OAuth enrollment for authorized use of the plugin.
// No passwords, access tokens, refresh tokens or raw Java logs are printed.
const fs=require("node:fs"),fsp=require("node:fs/promises"),path=require("node:path");
const {spawn}=require("node:child_process"),{createHash}=require("node:crypto");
const {createInterface}=require("node:readline"),{pathToFileURL}=require("node:url");
const {setTimeout:sleep}=require("node:timers/promises");
const root=path.join(__dirname,"runner-lavalink-runtime");
const server=path.join(root,"lavalink-4.3.0");
const java=path.join(root,"temurin-21.0.13.1","bin","java");
const jar=path.join(server,"Lavalink.jar");
const tokenFile=path.join(server,".youtube-refresh-token");
const log=x=>console.log("[LAVALINK OAUTH] "+x);
const fail=code=>Object.assign(Error(code),{code});
const YAML="server:\n  port: ${LAVALINK_PORT:2333}\n  address: 127.0.0.1\n  http2:\n    enabled: false\nlavalink:\n  plugins:\n    - dependency: \"dev.lavalink.youtube:youtube-plugin:1.18.2\"\n      repository: \"https://maven.lavalink.dev/releases\"\n      snapshot: false\n  server:\n    password: \"${LAVALINK_PASSWORD}\"\n    sources:\n      youtube: false\n      bandcamp: false\n      soundcloud: false\n      twitch: false\n      vimeo: false\n      http: false\n      local: false\n    bufferDurationMs: 400\n    frameBufferDurationMs: 5000\n    opusEncodingQuality: 10\n    resamplingQuality: HIGH\n    youtubePlaylistLoadLimit: 10\nplugins:\n  youtube:\n    enabled: true\n    allowSearch: true\n    allowDirectVideoIds: true\n    allowDirectPlaylistIds: false\n    clients:\n      - WEB\n      - MUSIC\n      - TV\n    oauth:\n      enabled: true\n      skipInitialization: false\nlogging:\n  level:\n    root: INFO\n  request:\n    enabled: false\n";
const LOGBACK='<?xml version="1.0" encoding="UTF-8"?><configuration><appender name="STDOUT" class="ch.qos.logback.core.ConsoleAppender"><encoder><pattern>%msg%n</pattern></encoder></appender><logger name="dev.lavalink.youtube.http.YoutubeOauth2Handler" level="INFO"/><root level="WARN"><appender-ref ref="STDOUT"/></root></configuration>';
function startupCategory(line){
 const s=String(line).slice(0,8192);
 if(/address already in use|port 2333 was already in use|BindException/i.test(s))return "PORT_IN_USE";
 if(/could not reserve enough space|OutOfMemoryError|cannot allocate memory/i.test(s))return "MEMORY_LIMIT";
 if(/UnsupportedClassVersionError/i.test(s))return "JAVA_VERSION";
 if(/ConfigDataLocationNotFoundException|ConfigDataResourceNotFoundException|could not resolve placeholder|Failed to bind properties|ScannerException|ParserException|DuplicateKeyException/i.test(s))return "CONFIGURATION";
 if(/Logging system failed to initialize|Logback configuration error|Could not initialize Logback|JoranException/i.test(s))return "LOGGING_CONFIG";
 if(/SSLHandshakeException|PKIX path building failed/i.test(s))return "TLS_ERROR";
 if(/UnknownHostException|ConnectException|SocketTimeoutException/i.test(s))return "NETWORK_ERROR";
 if(/NoClassDefFoundError|ClassNotFoundException|NoSuchMethodError/i.test(s))return "PLUGIN_CLASS_LOADING";
 if(/Failed to fetch OAuth2 token response|Failed to acquire HTTP interface for token polling|Unhandled OAuth2 error/i.test(s))return "OAUTH_PROVIDER_ERROR";
 if(/BeanCreationException|UnsatisfiedDependencyException/i.test(s))return "SPRING_INITIALIZATION";
 if(/Application run failed|APPLICATION FAILED TO START/i.test(s))return "APPLICATION_START_FAILED";
 return null;
}
function parseOAuthLine(line){
 const s=String(line).trim();
 let m=s.match(/^OAUTH INTEGRATION: To give youtube-source access to your account, go to (\S+) and enter code ([A-Z0-9-]{4,20})$/i);
 if(m){
  try{
   const url=new URL(m[1]);
   if(url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&
      ((["www.google.com","google.com"].includes(url.hostname)&&url.pathname==="/device")||
       (["www.youtube.com","youtube.com"].includes(url.hostname)&&url.pathname==="/activate"))) {
    return {type:"device",url:url.href,code:m[2]};
   }
  }catch{}
  return {type:"error",code:"UNEXPECTED_VERIFICATION_URL"};
 }
 m=s.match(/^OAUTH INTEGRATION: Token retrieved successfully\. Store your refresh token as this can be reused\. \(([^()\s]{16,4096})\)$/);
 if(m)return {type:"token",token:m[1]};
 if(/OAUTH INTEGRATION: The device token has expired/i.test(s))return {type:"error",code:"DEVICE_CODE_EXPIRED"};
 if(/OAUTH INTEGRATION: Account linking was denied/i.test(s))return {type:"error",code:"ACCOUNT_LINK_DENIED"};
 if(/Unhandled OAuth2 error/i.test(s))return {type:"error",code:"OAUTH_PROVIDER_ERROR"};
 return null;
}
async function readPrivate(file,max){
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
 const h=createHash("sha256");for await(const b of fs.createReadStream(jar))h.update(b);
 if(h.digest("hex")!=="bb1f0deb2439fa61d13fd7ac2eaf30ce4efa1f4d8cc622d5cacebdae019219ca")throw fail("JAR_INVALID");
}
async function enroll(password,cfg,logging){
 const safeEnv=Object.fromEntries(["PATH","HOME","LANG","LC_ALL","TMPDIR"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 const child=spawn(java,["-Xms128M","-Xmx512M","-jar",jar,
 "--spring.config.additional-location="+pathToFileURL(cfg).href,"--logging.config="+pathToFileURL(logging).href],
 {cwd:server,env:{...safeEnv,LAVALINK_PORT:"2333",LAVALINK_PASSWORD:password},stdio:["ignore","pipe","pipe"]});
 let closed=false,settled=false,shown=false;
 const categories=new Set();
 let exitCode=null,exitSignal=null;
 const done=new Promise(resolve=>child.once("close",(code,signal)=>{closed=true;exitCode=code;exitSignal=signal;resolve();}));
 let resolveResult,rejectResult;
 const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject;});
 const reject=code=>{if(!settled){settled=true;rejectResult(fail(code));}};
 const timer=setTimeout(()=>reject("OAUTH_TIMEOUT"),15*60*1000);
 const signalHandlers=["SIGINT","SIGTERM"].map(sig=>{const fn=()=>reject("USER_STOPPED");process.once(sig,fn);return [sig,fn];});
 const readers=[child.stdout,child.stderr].map(stream=>createInterface({input:stream,crlfDelay:Infinity}));
 for(const reader of readers)reader.on("line",line=>{
  const category=startupCategory(line);
  if(category)categories.add(category);
  if(settled)return;
  const event=parseOAuthLine(line);
  if(!event)return;
  if(event.type==="device"&&!shown){
   shown=true;log("VERIFICATION_URL="+event.url);log("DEVICE_CODE="+event.code);
   log("AUTHORIZE_ONLY_IF_YOU_ACCEPT_THE_PERMISSIONS");
  }else if(event.type==="error")reject(event.code);
  else if(event.type==="token"){
   settled=true;resolveResult(event.token);
  }
 });
 child.once("error",()=>reject("JAVA_START_FAILED"));
 child.once("close",()=>reject("JAVA_EXITED_BEFORE_AUTH"));
 log("JAVA_START_REQUESTED");
 try{
  const token=await result;
  // Exclusive creation. Do not overwrite an existing credential.
  const file=await fsp.open(tokenFile,"wx",0o600);
  try{await file.writeFile(token+"\n");await file.sync();}finally{await file.close();}
  log("TOKEN_SAVED_PRIVATE");
 }catch(e){
  log("JAVA_DIAGNOSTICS="+([...categories].join(",")||"UNKNOWN"));
  log("JAVA_EXIT_CODE="+(Number.isInteger(exitCode)?exitCode:"unknown")+" SIGNAL="+(["SIGTERM","SIGKILL","SIGINT","SIGABRT","SIGSEGV"].includes(exitSignal)?exitSignal:"none"));
  throw e;
 }finally{
  clearTimeout(timer);
  for(const [sig,fn] of signalHandlers)process.removeListener(sig,fn);
  for(const reader of readers)reader.close();
  child.stdout.resume();child.stderr.resume();
  if(!closed){child.kill("SIGTERM");await Promise.race([done,sleep(8000)]);if(!closed){child.kill("SIGKILL");await done;}}
  log("SERVER_STOPPED");
 }
}
async function main(){
 log("START");
 if(process.platform!=="linux"||process.arch!=="x64")throw fail("PLATFORM_UNSUPPORTED");
 for(const dir of [root,server]){
  const st=await fsp.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink())throw fail("UNSAFE_DIRECTORY");
 }
 await verifyJar();
 if(fs.existsSync(tokenFile)){await readPrivate(tokenFile,4096);log("RESULT=TOKEN_ALREADY_CONFIGURED");return;}
 const password=await readPrivate(path.join(server,".lavalink-password"),128);
 if(!/^[a-f0-9]{64}$/.test(password))throw fail("PASSWORD_FILE_INVALID");
 const lock=path.join(root,"setup.lock"),fd=await fsp.open(lock,"wx",0o600);
 let temp;
 try{
  temp=await fsp.mkdtemp(path.join(root,"oauth-enroll-"));
  const cfg=path.join(temp,"application.yml"),logging=path.join(temp,"logback.xml");
  await fsp.writeFile(cfg,YAML,{mode:0o600,flag:"wx"});
  await fsp.writeFile(logging,LOGBACK,{mode:0o600,flag:"wx"});
  await enroll(password,cfg,logging);
  log("RESULT=OAUTH_CREDENTIAL_STORED");
 }finally{
  try{if(temp)await fsp.rm(temp,{recursive:true,force:true});}finally{await fd.close();await fsp.rm(lock,{force:true});}
 }
 log("END");
}
if(require.main===module)main().catch(e=>{log("RESULT=FAILED CODE="+(typeof e.code==="string"&&/^[A-Z_0-9]{1,60}$/.test(e.code)?e.code:"OAUTH_FAILED"));process.exitCode=1;});
module.exports={parseOAuthLine,startupCategory};
