"use strict";
// Standalone Altare migration launcher. Old checkout is never overwritten.
const fs=require("node:fs"),fsp=require("node:fs/promises"),path=require("node:path"),os=require("node:os");
const {spawn,spawnSync}=require("node:child_process"),{createHash}=require("node:crypto"),{parseEnv}=require("node:util");
const TARGET="a6350f273cbd46d586ce6b4efde6799a1f4ffdcc";
const DEPENDENCY_FROM="ad385ad9b88eeedf79ca0949dc171a8108709f64",DEPENDENCY_TO="8b6ee8083fbcb4f5a926ec8da5351ce777127954";
const DEPENDENCY_PATHS=Object.freeze([".github/workflows/diagnose-btch-import.yml",".github/workflows/prepare-btch-lockfile.yml","package-lock.json","package.json","releases/altare-approved.json","scripts/altare-btch-migration-launch.cjs","src/utils/btchMedia.js","src/utils/runnerAudioResponseSafety.js","src/utils/runnerLocalMedia.js","tests/altare-dependency-bootstrap.test.js","tests/runner-btch-search.test.js","tests/runner-local-media.test.js"]);
const dependencyPath=p=>p==="package.json"||p==="package-lock.json";
const dependencyPair=(a,b)=>(a===DEPENDENCY_FROM&&b===DEPENDENCY_TO)||(a===DEPENDENCY_TO&&b===DEPENDENCY_FROM);
function exactDependencyScope(a,b,paths){return dependencyPair(a,b)&&JSON.stringify([...paths].sort())===JSON.stringify(DEPENDENCY_PATHS);}
const dir=path.join(__dirname,"runner-gitplog-a6350f2");
const oldDir=path.join(__dirname,"runner-candidate-5702786");
const relativeAuth="src/sessions/local-session-nova";
const CHECKER="\"use strict\";\nconst assert=require(\"node:assert/strict\"),sdk=require(\"gitplog\");\nasync function check(dir){\n assert.throws(()=>require.resolve(\"@whiskeysockets/baileys\"),{code:\"MODULE_NOT_FOUND\"});\n const {state,saveCreds}=await sdk.useMultiFileAuthState(dir);\n assert.equal(state.creds.registered,true);\n for(const k of [\"noiseKey\",\"signedIdentityKey\",\"signedPreKey\",\"me\"])assert.ok(state.creds[k]);\n await saveCreds();\n const reopened=await sdk.useMultiFileAuthState(dir);\n assert.deepEqual(reopened.state.creds,state.creds);\n}\nif(require.main===module)check(process.argv[2]).catch(()=>{console.error(\"AUTH_COMPATIBILITY_FAILED\");process.exitCode=1;});\nmodule.exports={check};\n";
const REPO="https://github.com/runnerbot1122-dev/runner-bot.git";
const AUTH_MAX_FILES=100000,AUTH_MAX_BYTES=512*1024*1024;
function authInventorySummary(dir){
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error("AUTH_DIRECTORY_INVALID");
 const entries=fs.readdirSync(dir,{withFileTypes:true});
 const creds=entries.find(e=>e.name==="creds.json");
 const count=entries.length;
 return {count,hasCreds:Boolean(creds?.isFile()&&!creds.isSymbolicLink()),directories:entries.filter(e=>e.isDirectory()).length,jsonFiles:entries.filter(e=>e.isFile()&&e.name.endsWith(".json")).length};
}
function validateAuthInventory(dir,{log=console.log}={}){
 const s=authInventorySummary(dir);
 log("[GITPLOG] AUTH_INVENTORY files="+s.count+" json="+s.jsonFiles+" directories="+s.directories+" creds_present="+s.hasCreds);
 if(!s.hasCreds)throw Error("AUTH_CREDS_MISSING");
 if(s.count>AUTH_MAX_FILES)throw Error("AUTH_FILE_COUNT_LIMIT");
 return s;
}
function safeAuthBasename(name){
 return typeof name==="string"&&name.length>0&&Buffer.byteLength(name,"utf8")<=255&&name!=="."&&name!==".."&&!/[/\\\x00-\x1f\x7f\uFFFD]/.test(name)&&path.basename(name)===name;
}
function inventory(dir){
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error("AUTH_DIRECTORY_INVALID");
 const entries=fs.readdirSync(dir).sort();
 if(!entries.includes("creds.json"))throw Error("AUTH_CREDS_MISSING");
 if(entries.length>AUTH_MAX_FILES)throw Error("AUTH_FILE_COUNT_LIMIT");
 let total=0;
 return entries.map(name=>{
  // Preserve regular auxiliary files and SDK key filenames verbatim, never execute them.
  if(!safeAuthBasename(name))throw Error("AUTH_FILENAME_INVALID");
  const file=path.join(dir,name),s=fs.lstatSync(file);
  if(!s.isFile()||s.isSymbolicLink()||(name==="creds.json"&&s.size<1)||s.size>8*1024*1024)throw Error("AUTH_FILE_INVALID");
  total+=s.size;if(total>AUTH_MAX_BYTES)throw Error("AUTH_SIZE_LIMIT");
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
   const opened=fs.fstatSync(fd);
   if(!opened.isFile()||opened.size!==s.size||opened.ino!==s.ino||opened.dev!==s.dev)throw Error("AUTH_SOURCE_CHANGED");
   const b=fs.readFileSync(fd);
   if(b.length!==s.size)throw Error("AUTH_SOURCE_CHANGED");
   return {name,size:s.size,hash:createHash("sha256").update(b).digest("hex")};
  }finally{fs.closeSync(fd);}
 });
}
function copyAuth(source,dest){
 const before=inventory(source);
 fs.mkdirSync(dest,{mode:0o700});
 try{
  for(const item of before){
   const src=path.join(source,item.name),fd=fs.openSync(src,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
   try{
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.size!==item.size)throw Error("AUTH_SOURCE_CHANGED");
    const bytes=fs.readFileSync(fd);
    if(createHash("sha256").update(bytes).digest("hex")!==item.hash)throw Error("AUTH_SOURCE_CHANGED");
    fs.writeFileSync(path.join(dest,item.name),bytes,{mode:0o600,flag:"wx"});
   }finally{fs.closeSync(fd);}
  }
  if(JSON.stringify(inventory(source))!==JSON.stringify(before)||JSON.stringify(inventory(dest))!==JSON.stringify(before))throw Error("AUTH_SOURCE_CHANGED");
  return before.length;
 }catch(e){fs.rmSync(dest,{recursive:true,force:true});throw e;}
}
// Never print raw subprocess output: git/npm and auth errors can contain secrets.
function commandStage(cmd,args){
 if(cmd==="git"){
  const op=args.find(x=>["init","fetch","checkout","rev-parse","status","diff"].includes(x));
  return "GIT_"+(op||"unknown").replace(/-/g,"_").toUpperCase();
 }
 if(cmd==="npm"&&args[0]==="--version")return "NPM_VERSION";
 if(cmd==="npm"&&args[0]==="ci")return "NPM_CI";
 if(cmd==="npm"&&args[0]==="rebuild"){const name=args[1];return name==="canvas"?"NPM_REBUILD_CANVAS":name==="es5-ext"?"NPM_REBUILD_ES5_EXT":name==="protobufjs"?"NPM_REBUILD_PROTOBUFJS":"NPM_REBUILD";}
 if(args[0]==="-e"&&String(args[1]).includes("DEPENDENCY_EXPORTS"))return "DEPENDENCY_IMPORT";
 if(args[0]==="-e")return "NATIVE_SMOKE";
 if(args[0]==="scripts/prepare-gitplog-migration.cjs")return "LOCK_CHECK";
 if(args[0]==="scripts/gitplog-auth-roundtrip.cjs")return "SYNTHETIC_AUTH";
 if(args[0]==="--check")return "CONFIG_SYNTAX";
 if(typeof args[0]==="string"&&path.basename(args[0])==="check.cjs")return "LOCAL_AUTH_COPY";
 return "SUBPROCESS";
}
function failureOutput(result){
 return (String(result.stderr||"")+"\n"+String(result.stdout||"")+"\n"+String(result.debug||"")).split(/\r?\n/).filter(line=>!/(?:^|\s)(?:npm\s+)?warn(?:ing)?\s|deprecated\s/i.test(line)).join("\n");
}
function npmErrorCode(result){
 const output=failureOutput(result);
 const matches=[...output.matchAll(/(?:^|\n)\s*(?:\d+\s+)?(?:npm\s+)?(?:ERR!|error)\s+code\s+([A-Z][A-Z0-9_]{1,30}|\d{1,3})\b/gi)];
 const known=new Set(["1","2","128","129","130","137","E404","E403","E401","EALLOWGIT","EALLOWREMOTE","EALLOWSCRIPTS","ETARGET","EUSAGE","ERESOLVE","EINTEGRITY","EBADPLATFORM","EBADENGINE","ENOENT","EACCES","EPERM","ENOSPC","EDQUOT","EAI_AGAIN","ENOTFOUND","ECONNRESET","ECONNREFUSED","ETIMEDOUT","ERR_SOCKET_TIMEOUT","UNKNOWN"]);
 const value=matches.at(-1)?.[1]?.toUpperCase();
 return known.has(value)?value:"UNKNOWN";
}
function npmTransportEnv(env){
 // Preserve the exact public helper repository and commit; use normal HTTPS
 // rather than SSH authentication for this single dependency.
 const key="url.https://github.com/zqdevelopers/zq_baileys_helper.git.insteadOf";
 return Object.assign(env,{
  GIT_CONFIG_COUNT:"2",
  GIT_CONFIG_KEY_0:key,GIT_CONFIG_VALUE_0:"ssh://git@github.com/zqdevelopers/zq_baileys_helper.git",
  GIT_CONFIG_KEY_1:key,GIT_CONFIG_VALUE_1:"git@github.com:zqdevelopers/zq_baileys_helper.git"
 });
}
// Explicit npm 12 project policy, restricted to the reviewed frozen dependency graph.
function createNpmInstallPolicy(dir){
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,"package.json"),"utf8"));
 const lock=JSON.parse(fs.readFileSync(path.join(dir,"package-lock.json"),"utf8"));
 const dep="github:zqdevelopers/zq_baileys_helper",resolved="git+ssh://git@github.com/zqdevelopers/zq_baileys_helper.git#3c82153fdc1c07eef2f342fb3c80b8b32839e4ee";
 const git=Object.entries(lock.packages||{}).filter(([name,v])=>/^(?:git(?:\+[^:]+)?:|github:|gitlab:|bitbucket:|ssh:)/i.test(v.resolved||""));
 if(manifest.dependencies?.zqbaileys_helper!==dep||lock.packages?.[""]?.dependencies?.zqbaileys_helper!==dep||git.length!==1||git[0][0]!=="node_modules/zqbaileys_helper"||git[0][1].resolved!==resolved||git[0][1].version!=="1.0.6")throw Error("UNREVIEWED_GIT_DEPENDENCY");
 const approved={"node_modules/canvas":"3.2.3","node_modules/es5-ext":"0.10.64","node_modules/protobufjs":"7.6.6"};
 const required=Object.entries(lock.packages).filter(([name,v])=>v.hasInstallScript&&!v.optional);
 if(required.length!==3||required.some(([name,v])=>approved[name]!==v.version))throw Error("UNREVIEWED_INSTALL_LIFECYCLE");
 if(Object.entries(lock.packages).some(([name,v])=>v.hasInstallScript&&v.optional&&(name!=="node_modules/fsevents"||JSON.stringify(v.os)!=='["darwin"]'||v.version!=="2.3.3")))throw Error("UNREVIEWED_INSTALL_LIFECYCLE");
 // .npmrc is local to this disposable checkout, never a global policy.
 // The original project, lockfile and manifest remain unchanged.
 const file=path.join(dir,".npmrc");
 const text="allow-git=root\nallow-scripts=canvas@3.2.3,es5-ext@0.10.64,protobufjs@7.6.6\n";
 fs.writeFileSync(file,text,{flag:"wx",mode:0o600});
 return ()=>fs.unlinkSync(file);
}
function readNpmDebug(dir){
 if(!dir)return "";
 const logs=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&/^[a-zA-Z0-9_.-]+debug-\d+\.log$/.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name)).slice(-3);
 return logs.map(e=>{
  const file=path.join(dir,e.name),fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{const s=fs.fstatSync(fd);if(!s.isFile())return "";const n=Math.min(s.size,512*1024),bytes=Buffer.alloc(n);fs.readSync(fd,bytes,0,n,s.size-n);return bytes.toString("utf8");}finally{fs.closeSync(fd);}
 }).join("\n");
}
// Bounded diagnostic excerpt. No environment dump, headers, config contents,
// private paths, URLs with credentials, or arbitrary long tokens are printed.
function npmDiagnosticLines(result){
 const output=failureOutput(result);
 const selected=output.split(/\r?\n/).filter(line=>/^\s*(?:npm\s+(?:ERR!|error)\s|\d+\s+error\s|\d+\s+verbose\s+(?:stack|exit|code)|\d+\s+http\s+fetch.*failed|\d+\s+info\s+using\s+(?:npm|node)@)|Exit handler never called|cb\(\) never called/i.test(line));
 const scrub=line=>line
  .replace(/https?:\/\/[^\s"'<>]+/gi,url=>{try{const u=new URL(url);return "[url:"+(["registry.npmjs.org","github.com","codeload.github.com","api.github.com"].includes(u.hostname)?u.hostname:"redacted")+"]";}catch{return "[url]";}})
  .replace(/(?:[A-Za-z]:)?\/(?:home|root|tmp|var|usr|opt|mnt|app|private)\/[^\s"'<>]+/g,"[path]")
  .replace(/\b(?:authorization|cookie|password|passwd|_authToken|token|secret|api[_-]?key)\b\s*[:=]\s*[^\s,;]+/gi,"[redacted]")
  .replace(/\b(?:Bearer|Basic)\s+\S+/gi,"[redacted]")
  .replace(/\b[A-Za-z0-9_+=.-]{32,}\b/g,"[redacted]")
  .replace(/[\x00-\x1f\x7f]/g," ").trim().slice(0,220);
 return [...new Set(selected.map(scrub).filter(Boolean))].slice(-16);
}
function failureReason(result){
 const code=result.error?.code;
 if(code==="ETIMEDOUT")return "TIMEOUT";
 if(code==="ENOBUFS")return "OUTPUT_LIMIT";
 if(code==="ENOENT")return "EXECUTABLE_MISSING";
 if(code==="EACCES"||code==="EPERM")return "EXEC_PERMISSION";
 if(result.signal==="SIGKILL")return "SIGKILL";
 if(result.signal==="SIGTERM")return "SIGTERM";
 const output=failureOutput(result);
 const patterns=[
  [/EALLOWGIT|Fetching packages of type "git" have been disabled/i,"NPM_GIT_POLICY"],
  [/EALLOWREMOTE/i,"NPM_REMOTE_POLICY"],
  [/EALLOWSCRIPTS/i,"NPM_SCRIPT_POLICY"],
  [/ENOSPC|no space left on device/i,"DISK_FULL"],
  [/EDQUOT|disk quota exceeded/i,"DISK_QUOTA"],
  [/EAI_AGAIN|ENOTFOUND|could not resolve host|temporary failure in name resolution/i,"DNS"],
  [/ECONNRESET|ECONNREFUSED|ETIMEDOUT|ERR_SOCKET_TIMEOUT|failed to connect|connection timed out|network is unreachable/i,"NETWORK"],
  [/SSL certificate problem|CERT_HAS_EXPIRED|SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|unable to get local issuer certificate/i,"TLS"],
  [/authentication failed|could not read Username|permission denied \(publickey\)|repository not found|host key verification failed/i,"GIT_ACCESS"],
  [/git dep preparation failed|an unknown git error occurred|git --no-replace-objects|git error code 128/i,"GIT_DEPENDENCY"],
  [/ETARGET|No matching version found/i,"NPM_VERSION_NOT_FOUND"],
  [/E401|401 Unauthorized/i,"NPM_AUTH"],
  [/dubious ownership/i,"GIT_OWNERSHIP"],
  [/not our ref|couldn't find remote ref/i,"GIT_REF"],
  [/ERESOLVE/i,"NPM_DEPENDENCY_RESOLUTION"],
  [/EINTEGRITY/i,"NPM_INTEGRITY"],
  [/EBADPLATFORM|unsupported platform|unsupported architecture/i,"NPM_PLATFORM"],
  [/EBADENGINE/i,"NPM_ENGINE"],
  [/EUSAGE|npm ci.*(?:in sync|lockfile)/i,"NPM_LOCK_MISMATCH"],
  [/E404|404 Not Found/i,"NPM_PACKAGE_NOT_FOUND"],
  [/E403|403 Forbidden/i,"ACCESS_DENIED"],
  [/gyp ERR!|prebuild-install (?:error|failed)|ERR_DLOPEN_FAILED|GLIBC_[0-9]|cannot open shared object file|node-gyp rebuild.*(?:failed|error)/i,"NATIVE_DEPENDENCY"],
  [/FATAL ERROR:.*heap out of memory|JavaScript heap out of memory/i,"NODE_MEMORY"],
  [/MODULE_NOT_FOUND|Cannot find module|ERR_MODULE_NOT_FOUND/i,"MODULE_MISSING"],
  [/Exit handler never called|cb\(\) never called/i,"NPM_INTERNAL_EXIT"],
  [/AUTH_COMPATIBILITY_FAILED/i,"AUTH_COMPATIBILITY"],
  [/GITPLOG_SYNTHETIC_AUTH_FAILED/i,"SYNTHETIC_AUTH_FAILED"],
  [/GITPLOG_LOCK_ROOT_INVALID|GITPLOG_LOCK_IDENTITY_INVALID|SECOND_WHATSAPP_SDK_PRESENT/i,"LOCK_IDENTITY"],
  [/EACCES|EPERM|permission denied|read-only file system/i,"FILE_PERMISSION"]
 ];
 for(const [pattern,reason] of patterns)if(pattern.test(output))return reason;
 return "NONZERO_EXIT";
}
function nativeFailurePackage(result){
 const output=failureOutput(result);
 // Only recognize a failing package directory from npm/gyp's explicit path or cwd.
 const matches=[...output.matchAll(/(?:^|\n)\s*(?:npm\s+(?:ERR!\s+|error\s+)?path\s+|(?:npm\s+(?:ERR!\s+|error\s+)?)?gyp\s+ERR!\s+cwd\s+)[^\r\n]*\/node_modules\/(canvas|sharp|whatsapp-rust-bridge)(?:\/[^\r\n]*)?\s*(?=\r?\n|$)/gi)];
 const names=[...new Set(matches.map(x=>x[1].toLowerCase()))];
 return names.length===1?names[0]:null;
}
function run(dir,cmd,args,{timeout=180000,capture=false,invoke=spawnSync,log=console.log}={}){
 const env=Object.fromEntries(["PATH","HOME","USER","LANG","LC_ALL","TMPDIR"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 Object.assign(env,{CI:"true",GIT_TERMINAL_PROMPT:"0",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null"});
 const stage=commandStage(cmd,args);
 log("[GITPLOG] STEP "+stage+" START");
 let debugDir,result,releasePolicy;
 if(cmd==="npm"){
  npmTransportEnv(env);
  if(invoke===spawnSync){
   debugDir=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-npm-debug-"));
   fs.chmodSync(debugDir,0o700);
   env.npm_config_logs_dir=debugDir;
   env.npm_config_loglevel="verbose";
  }
 }
 try{
  if(cmd==="npm"&&["ci","rebuild"].includes(args[0])&&invoke===spawnSync){
   releasePolicy=createNpmInstallPolicy(dir);
   log("[GITPLOG] NPM_POLICY root_git=approved scripts=3");
  }
  result=invoke(cmd,args,{cwd:dir,env,timeout,encoding:"utf8",maxBuffer:8*1024*1024,stdio:["ignore","pipe","pipe"]});
  if(debugDir&&(result.status!==0||result.error)){
   try{result.debug=readNpmDebug(debugDir);}catch{}
  }
 }finally{if(releasePolicy)releasePolicy();if(debugDir)fs.rmSync(debugDir,{recursive:true,force:true});}

 if(result.status!==0||result.error){
  const reason=failureReason(result);
  log("[GITPLOG] STEP "+stage+" FAILED reason="+reason+" exit="+(Number.isInteger(result.status)?result.status:"none"));
  if(cmd==="npm"){
   log("[GITPLOG] NPM_ERROR_CODE "+npmErrorCode(result));
   for(const line of npmDiagnosticLines(result))log("[GITPLOG] NPM_DETAIL "+line);
   if(!npmDiagnosticLines(result).length)log("[GITPLOG] NPM_DETAIL no structured error lines captured; stderr_bytes="+Buffer.byteLength(String(result.stderr||""))+" stdout_bytes="+Buffer.byteLength(String(result.stdout||""))+" debug_bytes="+Buffer.byteLength(String(result.debug||"")));
  }
  const error=Error("PREFLIGHT_"+stage+"_"+reason);
  if(stage==="NPM_CI"&&reason==="NATIVE_DEPENDENCY"){
   const pkg=nativeFailurePackage(result);
   if(pkg){log("[GITPLOG] NATIVE_PACKAGE "+pkg);error.nativePackage=pkg;}
  }
  throw error;
 }
 log("[GITPLOG] STEP "+stage+" OK");
 return capture?(cmd==="git"&&args[0]==="status"?String(result.stdout||"").replace(/\r?\n$/,""):String(result.stdout||"").trim()):undefined;
}
const vaultKeys=['SUPABASE_URL','SUPABASE_SECRET_KEY','SESSION_VAULT_KEY','RUNNER_VAULT_SESSION_ID'];
const optionalKeys=['PAIRING_PHONE_NUMBER','GEMINI_API_KEY','GEMINI_MODEL','GROQ_API_KEY','GROQ_MODEL','OPENROUTER_API_KEY','OPENROUTER_MODEL','ANTHROPIC_API_KEY','CLAUDE_MODEL','NVIDIA_API_KEY','NVIDIA_MODEL','RUNNER_MEDIA_URL','RUNNER_MEDIA_API_KEY','RUNNER_API_URL','RUNNER_API_AUTH_MODE','RUNNER_API_KEY','KNIGHTBOT_API_KEY','API_URL','RUNNER_ALTARE_LIVE','RUNNER_ALTARE_PAIRING','RUNNER_MEDIA_AUTHORIZED_VIDEO_IDS'];
function readPrivate(name,allowed){
 const file=path.join(__dirname,name);
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||st.size>32768||(st.mode&0o077)!==0)throw Error('PRIVATE_CONFIG_PERMISSIONS');
 const cfg=parseEnv(fs.readFileSync(file,'utf8'));
 if(Object.keys(cfg).some(k=>!allowed.includes(k)))throw Error('PRIVATE_CONFIG_UNKNOWN_KEY');
 return cfg;
}

function assertDirectory(p){
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.isSymbolicLink())throw Error("MIGRATION_DIRECTORY_INVALID");
}
function authDirectory(root){
 assertDirectory(root);
 for(const part of ["src","sessions","local-session-nova"]){root=path.join(root,part);assertDirectory(root);}
 return root;
}
function assertStopped(root){
 // Altare is Linux; fail closed if a different process has either checkout as cwd.
 for(const name of fs.readdirSync("/proc").filter(n=>/^\d+$/.test(n))){
  if(Number(name)===process.pid)continue;
  let cwd;
  try{cwd=fs.readlinkSync("/proc/"+name+"/cwd");}
  catch(e){if(["ENOENT","ESRCH","EACCES","EPERM"].includes(e.code))continue;throw e;}
  if(cwd===root||cwd.startsWith(root+"/"))throw Error("EXISTING_BOT_PROCESS");
 }
}
function acquireLock(root){
 const lock=path.join(root,".altare-gitplog-migration.lock");
 const fd=fs.openSync(lock,"wx",0o600);
 fs.writeFileSync(fd,String(process.pid));fs.closeSync(fd);
 let released=false;
 return ()=>{if(!released){released=true;fs.unlinkSync(lock);}};
}
function checkAuthCopy(app,auth){
 const temp=fs.mkdtempSync(path.join(__dirname,".gitplog-auth-check-"));
 try{
  const copy=path.join(temp,"session");copyAuth(auth,copy);
  const script=path.join(temp,"check.cjs");
  // Resolve the sole installed SDK from the app, without loading the old checkout.
  const code=CHECKER.replace('require("gitplog")','require(require("node:module").createRequire('+JSON.stringify(path.join(app,"package.json"))+').resolve("gitplog"))').replace('require.resolve("@whiskeysockets/baileys")','require("node:module").createRequire('+JSON.stringify(path.join(app,"package.json"))+').resolve("@whiskeysockets/baileys")');
  fs.writeFileSync(script,code,{flag:"wx",mode:0o600});
  run(app,process.execPath,[script,copy]);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
function migrationRecord(root){
 const file=path.join(root,".altare-gitplog-activated.json");
 let fd;
 try{fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);}
 catch(e){if(e.code==="ENOENT")return null;throw Error("MIGRATION_RECORD_INVALID");}
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.size>4096||(s.mode&0o077)!==0)throw Error("MIGRATION_RECORD_INVALID");
  const record=JSON.parse(fs.readFileSync(fd,"utf8"));
  if(record.target!==TARGET||record.installation!==path.basename(dir)||record.session!=="local-session-nova")throw Error("MIGRATION_RECORD_INVALID");
  return record;
 }catch{throw Error("MIGRATION_RECORD_INVALID");}finally{fs.closeSync(fd);}
}
function recordActivation(root){
 if(migrationRecord(root))return;
 const file=path.join(root,".altare-gitplog-activated.json");
 const fd=fs.openSync(file,"wx",0o600);
 try{
  fs.writeFileSync(fd,JSON.stringify({target:TARGET,installation:path.basename(dir),session:"local-session-nova"})+"\n");
  fs.fsyncSync(fd);
 }finally{fs.closeSync(fd);}
}
function assertMigrationContinuity(root,installed){
 if(migrationRecord(root)&&!installed)throw Error("MIGRATED_SESSION_MISSING");
}
const CANVAS_INTEGRITY="sha512-PzE5nJZPz72YUAfo8oTp0u3fqqY7IzlTubneAihqDYAUcBk7ryeCmBbdJBEdaH0bptSOe2VT2Zwcb3UaFyaSWw==";
function verifyCanvasLock(root){
 const lock=JSON.parse(fs.readFileSync(path.join(root,"package-lock.json"),"utf8"));
 const entry=lock.packages?.["node_modules/canvas"];
 if(entry?.version!=="3.2.3"||entry.integrity!==CANVAS_INTEGRITY||entry.resolved!=="https://registry.npmjs.org/canvas/-/canvas-3.2.3.tgz")throw Error("CANVAS_LOCK_MISMATCH");
 return lock;
}
function canvasNative(root){
 let p=root;assertDirectory(p);
 for(const part of ["node_modules","canvas","build","Release"]){p=path.join(p,part);assertDirectory(p);}
 return p;
}
function readNativeBinary(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.size<4||s.size>64*1024*1024)throw Error("CANVAS_BINARY_INVALID");
  const b=fs.readFileSync(fd);
  if(b.length!==s.size||b[0]!==0x7f||b.subarray(1,4).toString()!=="ELF")throw Error("CANVAS_BINARY_INVALID");
  return b;
 }finally{fs.closeSync(fd);}
}
function recoverCanvas(stage,oldDir,execute=run){
 const lock=verifyCanvasLock(stage);verifyCanvasLock(oldDir);
 const lifecycle=Object.entries(lock.packages).filter(([name,v])=>v.hasInstallScript&&!v.optional).map(([name])=>name).sort();
 if(JSON.stringify(lifecycle)!==JSON.stringify(["node_modules/canvas","node_modules/es5-ext","node_modules/protobufjs"]))throw Error("CANVAS_LIFECYCLE_MISMATCH");
 const oldCanvas=path.join(oldDir,"node_modules/canvas");
 assertDirectory(oldCanvas);
 const installed=JSON.parse(fs.readFileSync(path.join(oldCanvas,"package.json"),"utf8"));
 if(installed.name!=="canvas"||installed.version!=="3.2.3")throw Error("CANVAS_INSTALLED_MISMATCH");
 const binary=readNativeBinary(path.join(canvasNative(oldDir),"canvas.node"));
 // Only the canvas binary is transferred; no SDK or node_modules tree is reused.
 const smoke="const c=require('canvas');const p=c.createCanvas(2,2);p.getContext('2d').fillRect(0,0,1,1);if(!p.toBuffer('image/png').length)process.exit(1);";
 execute(oldDir,process.execPath,["-e",smoke]);
 execute(stage,"npm",["ci","--ignore-scripts","--no-audit","--no-fund"],{timeout:600000});
 verifyCanvasLock(stage);
 const dest=path.join(stage,"node_modules/canvas");assertDirectory(dest);
 const fresh=JSON.parse(fs.readFileSync(path.join(dest,"package.json"),"utf8"));
 if(fresh.name!=="canvas"||fresh.version!=="3.2.3")throw Error("CANVAS_INSTALLED_MISMATCH");
 const build=path.join(dest,"build");fs.mkdirSync(build,{recursive:true});assertDirectory(build);
 const release=path.join(build,"Release");fs.mkdirSync(release,{recursive:true});assertDirectory(release);
 fs.writeFileSync(path.join(release,"canvas.node"),binary,{flag:"wx",mode:0o700});
 // Restore the other nonoptional lifecycle scripts explicitly.
 execute(stage,"npm",["rebuild","es5-ext","protobufjs","--no-audit","--no-fund"],{timeout:180000});
 execute(stage,process.execPath,["-e",smoke]);
 console.log("[GITPLOG] CANVAS_NATIVE_REUSE_OK version=3.2.3");
}
function assertReviewedLifecycles(stage){
 const lock=verifyCanvasLock(stage);
 const required=Object.entries(lock.packages).filter(([name,v])=>v.hasInstallScript&&!v.optional).map(([name])=>name).sort();
 const optional=Object.entries(lock.packages).filter(([name,v])=>v.hasInstallScript&&v.optional);
 if(JSON.stringify(required)!==JSON.stringify(["node_modules/canvas","node_modules/es5-ext","node_modules/protobufjs"])||
  optional.some(([name,v])=>name!=="node_modules/fsevents"||JSON.stringify(v.os)!=='["darwin"]')||process.platform!=="linux")throw Error("UNREVIEWED_INSTALL_LIFECYCLE");
}
function installDependencies(stage,oldDir,execute=run,{recover=recoverCanvas,log=console.log}={}){
 const args=["ci","--foreground-scripts","--no-audit","--no-fund"];
 try{execute(stage,"npm",args,{timeout:600000});}
 catch(error){
  if(["PREFLIGHT_NPM_CI_NONZERO_EXIT","PREFLIGHT_NPM_CI_NPM_INTERNAL_EXIT"].includes(error.message)){
   const cache=fs.mkdtempSync(path.join(stage,".npm-isolated-"));
   fs.chmodSync(cache,0o700);
   log("[GITPLOG] NPM_FRESH_CACHE_RETRY START");
   try{
    execute(stage,"npm",[...args,"--cache",cache],{timeout:600000});
    log("[GITPLOG] NPM_FRESH_CACHE_RETRY OK");
    return;
   }finally{fs.rmSync(cache,{recursive:true,force:true});}
  }
  if(error.message!=="PREFLIGHT_NPM_CI_NATIVE_DEPENDENCY"||(error.nativePackage&&error.nativePackage!=="canvas"))throw error;
  assertReviewedLifecycles(stage);
  log("[GITPLOG] NATIVE_INSTALL_ISOLATION START");
  // Fetch the exact committed packages first, then explicitly execute every
  // reviewed lifecycle script applicable to the Linux host. Do not activate
  // the session if any required script or functional probe fails.
  execute(stage,"npm",["ci","--ignore-scripts","--no-audit","--no-fund"],{timeout:600000});
  assertReviewedLifecycles(stage);
  for(const name of ["es5-ext","protobufjs"]){
   execute(stage,"npm",["rebuild",name,"--foreground-scripts","--no-audit","--no-fund"],{timeout:180000});
  }
  try{execute(stage,"npm",["rebuild","canvas","--foreground-scripts","--no-audit","--no-fund"],{timeout:180000});}
  catch(canvasError){
   if(canvasError.message!=="PREFLIGHT_NPM_REBUILD_CANVAS_NATIVE_DEPENDENCY")throw canvasError;
   log("[GITPLOG] CANVAS_NATIVE_RECOVERY START");
   recover(stage,oldDir,execute);
  }
  log("[GITPLOG] NATIVE_INSTALL_ISOLATION OK");
 }
}
function smokeNativeDependencies(stage,execute=run){
 const script="(async()=>{const c=require('canvas'),p=c.createCanvas(2,2);p.getContext('2d').fillRect(0,0,1,1);if(!p.toBuffer('image/png').length)throw Error('CANVAS_SMOKE');const sharp=require('sharp');const image=await sharp({create:{width:2,height:2,channels:3,background:'#123456'}}).png().toBuffer();if(!image.length)throw Error('SHARP_SMOKE');const sdk=require('gitplog');if(typeof sdk.useMultiFileAuthState!=='function'||typeof(sdk.default||sdk.makeWASocket)!=='function')throw Error('GITPLOG_SMOKE');})().catch(e=>{console.error(e.code||e.message);process.exitCode=1;});";
 execute(stage,process.execPath,["-e",script],{timeout:30000});
}

// The migration identity stays pinned to TARGET; the runtime revision can
// advance only across a specifically reviewed code-only diff.
const MENU_REVISION="ce76cb79c58398470aa3cb3e038fa5078295bd92";
const MENU_UPDATE_PATHS=Object.freeze([
 ".github/workflows/gitplog-frozen-validation.yml",
 "docs/gitplog-integration-status.md",
 "packages/runner-baileys/gitplog-menu.js",
 "scripts/altare-gitplog-launch.cjs",
 "src/commands/menu/menu.js",
 "src/utils/gitplogMenuCard.js",
 "tests/altare-gitplog-launch.test.js",
 "tests/gitplog-menu-card.test.js"
].sort());
function upgradeExistingMenu({root=__dirname,execute=run,ensureStopped=assertStopped}={}){
 const app=path.join(root,"runner-gitplog-a6350f2");
 if(!migrationRecord(root)||!fs.existsSync(app))throw Error("MENU_UPDATE_REQUIRES_MIGRATED_SESSION");
 assertDirectory(app);ensureStopped(app);ensureStopped(path.join(root,"runner-candidate-5702786"));
 const auth=authDirectory(app);
 validateAuthInventory(auth);
 const current=execute(app,"git",["rev-parse","HEAD"],{capture:true});
 if(current===MENU_REVISION)return;
 if(current!==TARGET)throw Error("MENU_UPDATE_BASE_MISMATCH");
 execute(app,"git",["-c","core.hooksPath=/dev/null","fetch","--depth=1",REPO,MENU_REVISION]);
 if(execute(app,"git",["rev-parse","FETCH_HEAD"],{capture:true})!==MENU_REVISION)throw Error("MENU_UPDATE_FETCH_MISMATCH");
 const diff=execute(app,"git",["diff","--name-only","--no-renames",TARGET,MENU_REVISION,"--"],{capture:true}).split("\n").filter(Boolean).sort();
 if(JSON.stringify(diff)!==JSON.stringify(MENU_UPDATE_PATHS))throw Error("MENU_UPDATE_SCOPE_MISMATCH");
 if(execute(app,"git",["status","--porcelain","--untracked-files=all","--",...MENU_UPDATE_PATHS],{capture:true}))throw Error("MENU_UPDATE_LOCAL_CHANGES");
 ensureStopped(app);
 // Normal checkout refuses conflicting local changes. No force, clean,
 // reset, reinstall, session copy, or old-auth fallback is permitted.
 execute(app,"git",["-c","core.hooksPath=/dev/null","checkout","--detach",MENU_REVISION]);
 if(execute(app,"git",["rev-parse","HEAD"],{capture:true})!==MENU_REVISION)throw Error("MENU_UPDATE_HEAD_MISMATCH");
 execute(app,process.execPath,["scripts/prepare-gitplog-migration.cjs","check-lock","."]);
 for(const name of ["packages/runner-baileys/gitplog-menu.js","src/commands/menu/menu.js","src/utils/gitplogMenuCard.js"])execute(app,process.execPath,["--check",name]);
 console.log("[GITPLOG] MENU_UPDATE_OK "+MENU_REVISION);
}

const AI_REVISION="9190ea7fa490c869110bb6d933bec5f0769f5ab1";
const AI_UPDATE_PATHS=Object.freeze({
  "a6350f273cbd46d586ce6b4efde6799a1f4ffdcc": [
    ".github/workflows/ai-terminal-v2.yml",
    ".github/workflows/gitplog-frozen-validation.yml",
    "docs/gitplog-integration-status.md",
    "figurinha-com-som/lib/index.mjs",
    "figurinha-com-som/lib/soundSticker.mjs",
    "package-lock.json",
    "package.json",
    "packages/runner-baileys/gitplog-menu.js",
    "packages/runner-baileys/gitplog-sound-sticker.js",
    "scripts/altare-gitplog-launch.cjs",
    "src/commands/member/play.js",
    "src/commands/menu/menu.js",
    "src/utils/aiChatbot.js",
    "src/utils/aiCodeAnswer.js",
    "src/utils/aiCommandDiscovery.js",
    "src/utils/aiConversation.js",
    "src/utils/aiExecutionReview.js",
    "src/utils/aiFunctionCalling.js",
    "src/utils/aiLocalQueryText.js",
    "src/utils/aiLocalVoiceReply.js",
    "src/utils/aiMemory.js",
    "src/utils/aiMultimodalContext.js",
    "src/utils/aiNativeCommandSequence.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiOrdinaryContext.js",
    "src/utils/aiPersonality.js",
    "src/utils/aiPlanDependencies.js",
    "src/utils/aiPlanPreview.js",
    "src/utils/aiPlannerContextBudget.js",
    "src/utils/aiPortableAgent.js",
    "src/utils/aiProviderHealth.js",
    "src/utils/aiProviderRecovery.js",
    "src/utils/aiProviders.js",
    "src/utils/aiReasoningProfile.js",
    "src/utils/aiReplyPersonalization.js",
    "src/utils/aiResponseRecovery.js",
    "src/utils/aiRichTable.js",
    "src/utils/aiSelfDiagnostics.js",
    "src/utils/aiSpokenCommand.js",
    "src/utils/aiTaskLedger.js",
    "src/utils/aiTaskResponseComposer.js",
    "src/utils/aiVoiceConversation.js",
    "src/utils/gitplogMenuCard.js",
    "src/utils/gitplogPublicPoll.js",
    "src/utils/gitplogTablePilot.js",
    "src/utils/runnerApi.js",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/ai-chatbot.test.js",
    "tests/ai-clarification.test.js",
    "tests/ai-code-answer.test.js",
    "tests/ai-command-discovery.test.js",
    "tests/ai-continuous-recovery.test.js",
    "tests/ai-memory.test.js",
    "tests/ai-multimodal-context.test.js",
    "tests/ai-natural-recovery.test.js",
    "tests/ai-ordinary-context.test.js",
    "tests/ai-personality.test.js",
    "tests/ai-plan-dependencies.test.js",
    "tests/ai-plan-preview.test.js",
    "tests/ai-poll-official-schema.test.js",
    "tests/ai-portable-agent.test.js",
    "tests/ai-provider-health.test.js",
    "tests/ai-provider-recovery.test.js",
    "tests/ai-reply-personalization.test.js",
    "tests/ai-rich-table-official-schema.test.js",
    "tests/ai-self-diagnostics.test.js",
    "tests/ai-spoken-command.test.js",
    "tests/ai-task-ledger.test.js",
    "tests/ai-voice-context-boundary.test.js",
    "tests/ai-voice-conversation.test.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/gitplog-menu-card.test.js",
    "tests/gitplog-native-sound-sticker.test.js",
    "tests/gitplog-public-poll.test.js",
    "tests/gitplog-table-pilot.test.js",
    "tests/runner-api-auth.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "ce76cb79c58398470aa3cb3e038fa5078295bd92": [
    ".github/workflows/ai-terminal-v2.yml",
    "docs/gitplog-integration-status.md",
    "figurinha-com-som/lib/index.mjs",
    "figurinha-com-som/lib/soundSticker.mjs",
    "package-lock.json",
    "package.json",
    "packages/runner-baileys/gitplog-sound-sticker.js",
    "scripts/altare-gitplog-launch.cjs",
    "src/commands/member/play.js",
    "src/utils/aiChatbot.js",
    "src/utils/aiCodeAnswer.js",
    "src/utils/aiCommandDiscovery.js",
    "src/utils/aiConversation.js",
    "src/utils/aiExecutionReview.js",
    "src/utils/aiFunctionCalling.js",
    "src/utils/aiLocalQueryText.js",
    "src/utils/aiLocalVoiceReply.js",
    "src/utils/aiMemory.js",
    "src/utils/aiMultimodalContext.js",
    "src/utils/aiNativeCommandSequence.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiOrdinaryContext.js",
    "src/utils/aiPersonality.js",
    "src/utils/aiPlanDependencies.js",
    "src/utils/aiPlanPreview.js",
    "src/utils/aiPlannerContextBudget.js",
    "src/utils/aiPortableAgent.js",
    "src/utils/aiProviderHealth.js",
    "src/utils/aiProviderRecovery.js",
    "src/utils/aiProviders.js",
    "src/utils/aiReasoningProfile.js",
    "src/utils/aiReplyPersonalization.js",
    "src/utils/aiResponseRecovery.js",
    "src/utils/aiRichTable.js",
    "src/utils/aiSelfDiagnostics.js",
    "src/utils/aiSpokenCommand.js",
    "src/utils/aiTaskLedger.js",
    "src/utils/aiTaskResponseComposer.js",
    "src/utils/aiVoiceConversation.js",
    "src/utils/gitplogPublicPoll.js",
    "src/utils/gitplogTablePilot.js",
    "src/utils/runnerApi.js",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/ai-chatbot.test.js",
    "tests/ai-clarification.test.js",
    "tests/ai-code-answer.test.js",
    "tests/ai-command-discovery.test.js",
    "tests/ai-continuous-recovery.test.js",
    "tests/ai-memory.test.js",
    "tests/ai-multimodal-context.test.js",
    "tests/ai-natural-recovery.test.js",
    "tests/ai-ordinary-context.test.js",
    "tests/ai-personality.test.js",
    "tests/ai-plan-dependencies.test.js",
    "tests/ai-plan-preview.test.js",
    "tests/ai-poll-official-schema.test.js",
    "tests/ai-portable-agent.test.js",
    "tests/ai-provider-health.test.js",
    "tests/ai-provider-recovery.test.js",
    "tests/ai-reply-personalization.test.js",
    "tests/ai-rich-table-official-schema.test.js",
    "tests/ai-self-diagnostics.test.js",
    "tests/ai-spoken-command.test.js",
    "tests/ai-task-ledger.test.js",
    "tests/ai-voice-context-boundary.test.js",
    "tests/ai-voice-conversation.test.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/gitplog-native-sound-sticker.test.js",
    "tests/gitplog-public-poll.test.js",
    "tests/gitplog-table-pilot.test.js",
    "tests/runner-api-auth.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "b62cd1d890c48714a92a28744afa2a56c5b45713": [
    "figurinha-com-som/lib/index.mjs",
    "figurinha-com-som/lib/soundSticker.mjs",
    "package-lock.json",
    "package.json",
    "packages/runner-baileys/gitplog-sound-sticker.js",
    "scripts/altare-gitplog-launch.cjs",
    "src/commands/member/play.js",
    "src/utils/aiConversation.js",
    "src/utils/aiFunctionCalling.js",
    "src/utils/aiLocalVoiceReply.js",
    "src/utils/aiMultimodalContext.js",
    "src/utils/aiNativeCommandSequence.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiPersonality.js",
    "src/utils/aiPortableAgent.js",
    "src/utils/aiProviders.js",
    "src/utils/aiRichTable.js",
    "src/utils/gitplogPublicPoll.js",
    "src/utils/gitplogTablePilot.js",
    "src/utils/runnerApi.js",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/ai-natural-recovery.test.js",
    "tests/ai-plan-dependencies.test.js",
    "tests/ai-provider-health.test.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/gitplog-native-sound-sticker.test.js",
    "tests/gitplog-public-poll.test.js",
    "tests/gitplog-table-pilot.test.js",
    "tests/runner-api-auth.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "281bead68258b86f9291a1360052dccdae09b200": [
    "figurinha-com-som/lib/index.mjs",
    "figurinha-com-som/lib/soundSticker.mjs",
    "package-lock.json",
    "package.json",
    "packages/runner-baileys/gitplog-sound-sticker.js",
    "scripts/altare-gitplog-launch.cjs",
    "src/commands/member/play.js",
    "src/utils/aiRichTable.js",
    "src/utils/gitplogPublicPoll.js",
    "src/utils/gitplogTablePilot.js",
    "src/utils/runnerApi.js",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/gitplog-native-sound-sticker.test.js",
    "tests/gitplog-public-poll.test.js",
    "tests/gitplog-table-pilot.test.js",
    "tests/runner-api-auth.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "d0985de5ba829d6af11159a105f154e5d23ae10b": [
    "package-lock.json",
    "package.json",
    "packages/runner-baileys/gitplog-sound-sticker.js",
    "scripts/altare-gitplog-launch.cjs",
    "src/commands/member/play.js",
    "src/utils/runnerApi.js",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/gitplog-native-sound-sticker.test.js",
    "tests/runner-api-auth.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "0b782586d327775903b4a72ea26453e57831f93e": [
    "package-lock.json",
    "package.json",
    "scripts/altare-gitplog-launch.cjs",
    "src/commands/member/play.js",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "2c8c210ddb6b8561c0598a59ded943297bbe3763": [
    "package-lock.json",
    "package.json",
    "scripts/altare-gitplog-launch.cjs",
    "src/commands/member/play.js",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "e663098a5ff8b59894070cebf3cc156b681fb09b": [
    "package-lock.json",
    "package.json",
    "scripts/altare-gitplog-launch.cjs",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "3fe325f0dc64ca1ef120bb74d529b4fa8dea62e4": [
    "package-lock.json",
    "package.json",
    "scripts/altare-gitplog-launch.cjs",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "cee666bc93763b33d8720e51a20dbf43a01207de": [
    "package-lock.json",
    "package.json",
    "scripts/altare-gitplog-launch.cjs",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "de26d2663fe87b9e3d7dd3bd17a03e085a7e1460": [
    "package-lock.json",
    "package.json",
    "scripts/altare-gitplog-launch.cjs",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "d46296daff8fae767861ad0aa364b246e62bc7ec": [
    "scripts/altare-gitplog-launch.cjs",
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/altare-gitplog-launch.test.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ],
  "b83e801ce6837934b54f0423eeb6884f58fe60cf": [
    "src/utils/runnerLocalMedia.js",
    "src/utils/runnerMediaFlow.js",
    "tests/runner-local-media.test.js",
    "tests/runner-media-current-flow.test.js"
  ]
});
// Upgrade the already activated checkout in place; no dependency install,
// old-session copy, pairing, or config rewrite. Only these exact diffs qualify.
const DISTUBE_VERSION="5.2.3";
const DISTUBE_INTEGRITY="sha512-DG63xAwYcJhTpxzgATfybPJMsy+UD86rvb1j/adTUMn4JLdpNr+0ymQv2zHTiIX0x8p+gSJ3UouricjLsqElvQ==";
function readDistubeManifest(dir){
 assertDirectory(dir);
 const p=path.join(dir,"package.json"),st=fs.lstatSync(p);
 if(!st.isFile()||st.isSymbolicLink()||st.size>131072)throw Error("DISTUBE_MANIFEST_INVALID");
 const m=JSON.parse(fs.readFileSync(p,"utf8"));
 if(m.name!=="@distube/ytdl-core")throw Error("DISTUBE_MANIFEST_INVALID");
 return m;
}
function verifyDistube(app,execute=run){
 const lock=JSON.parse(fs.readFileSync(path.join(app,"package-lock.json"),"utf8"));
 const entry=lock.packages?.["node_modules/@distube/ytdl-core"];
 if(entry?.version!==DISTUBE_VERSION||entry.integrity!==DISTUBE_INTEGRITY||entry.resolved!=="https://registry.npmjs.org/@distube/ytdl-core/-/ytdl-core-5.2.3.tgz"||lock.packages?.[""]?.dependencies?.["@distube/ytdl-core"]!==DISTUBE_VERSION)throw Error("DISTUBE_LOCK_MISMATCH");
 const dir=path.join(app,"node_modules","@distube","ytdl-core");
 if(readDistubeManifest(dir).version!==DISTUBE_VERSION)throw Error("DISTUBE_INSTALLED_VERSION_MISMATCH");
 execute(app,process.execPath,["-e","import('@distube/ytdl-core').then(m=>{if(typeof m.Ytdl!=='function'||m.Quality?.HighestAudio===undefined)throw Error('DISTUBE_EXPORTS');}).catch(()=>{process.exitCode=1;});"],{timeout:30000});
}
// Only the verified package is replaced. Keep its original directory until
// the surrounding code and session validation have both succeeded.
function beginDistubeUpdate(app,execute=run){
 const modules=path.join(app,"node_modules"),scope=path.join(modules,"@distube"),installed=path.join(scope,"ytdl-core");
 assertDirectory(modules);assertDirectory(scope);
 if(fs.readdirSync(scope).some(n=>n.startsWith(".distube-stage-")))throw Error("DISTUBE_INTERRUPTED_UPDATE");
 const previous=readDistubeManifest(installed);
 if(previous.version===DISTUBE_VERSION){verifyDistube(app,execute);return {commit(){},rollback(){}};}
 if(previous.version!=="5.2.1")throw Error("DISTUBE_UPDATE_BASE_MISMATCH");
 const stage=fs.mkdtempSync(path.join(scope,".distube-stage-")),backup=path.join(stage,"previous"),candidate=path.join(stage,"candidate");
 let moved=false,activated=false;
 function rollback(){
  if(activated){fs.rmSync(installed,{recursive:true,force:true});activated=false;}
  if(moved){fs.renameSync(backup,installed);moved=false;}
  fs.rmSync(stage,{recursive:true,force:true});
 }
 try{
  execute(stage,"npm",["pack","@distube/ytdl-core@5.2.3","--ignore-scripts","--registry=https://registry.npmjs.org/"],{timeout:120000});
  const archive=path.join(stage,"distube-ytdl-core-5.2.3.tgz"),st=fs.lstatSync(archive);
  if(!st.isFile()||st.isSymbolicLink()||st.size<1||st.size>32*1024*1024)throw Error("DISTUBE_ARCHIVE_INVALID");
  if("sha512-"+createHash("sha512").update(fs.readFileSync(archive)).digest("base64")!==DISTUBE_INTEGRITY)throw Error("DISTUBE_INTEGRITY_MISMATCH");
  fs.mkdirSync(candidate,{mode:0o700});
  execute(stage,"tar",["-xzf",archive,"-C",candidate,"--strip-components=1","--no-same-owner","--no-same-permissions"],{timeout:30000});
  const next=readDistubeManifest(candidate);
  if(next.version!==DISTUBE_VERSION||JSON.stringify(Object.entries(next.dependencies||{}).sort())!==JSON.stringify(Object.entries(previous.dependencies||{}).sort()))throw Error("DISTUBE_DEPENDENCY_MISMATCH");
  fs.renameSync(installed,backup);moved=true;
  fs.renameSync(candidate,installed);activated=true;
  verifyDistube(app,execute);
  return {commit(){fs.rmSync(stage,{recursive:true,force:true});},rollback};
 }catch(e){rollback();throw e;}
}
function upgradeExistingAi({root=__dirname,execute=run,ensureStopped=assertStopped,verifyAuth=checkAuthCopy,beginPackage=beginDistubeUpdate,verifyPackage=verifyDistube}={}){
 const app=path.join(root,"runner-gitplog-a6350f2");
 if(!migrationRecord(root)||!fs.existsSync(app))throw Error("AI_UPDATE_REQUIRES_MIGRATED_SESSION");
 assertDirectory(app);ensureStopped(app);ensureStopped(path.join(root,"runner-candidate-5702786"));
 const auth=authDirectory(app);validateAuthInventory(auth);
 const before=inventory(auth),current=execute(app,"git",["rev-parse","HEAD"],{capture:true});
 const protectedPaths=["package.json","package-lock.json","src/config/config.js"];
 const changes=current===AI_REVISION?[...new Set(Object.values(AI_UPDATE_PATHS).flat())]:AI_UPDATE_PATHS[current];
 if(!changes)throw Error("AI_UPDATE_BASE_MISMATCH");
 if(execute(app,"git",["status","--porcelain","--untracked-files=all","--",...changes,...protectedPaths.slice(0,2)],{capture:true}))throw Error("AI_UPDATE_LOCAL_CHANGES");
 if(current===AI_REVISION){verifyPackage(app,execute);return;}
 execute(app,"git",["-c","core.hooksPath=/dev/null","fetch","--depth=1",REPO,AI_REVISION]);
 if(execute(app,"git",["rev-parse","FETCH_HEAD"],{capture:true})!==AI_REVISION)throw Error("AI_UPDATE_FETCH_MISMATCH");
 const diff=execute(app,"git",["diff","--name-only","--no-renames",current,AI_REVISION,"--"],{capture:true}).split("\n").filter(Boolean).sort();
 if(JSON.stringify(diff)!==JSON.stringify(changes))throw Error("AI_UPDATE_SCOPE_MISMATCH");
 ensureStopped(app);
 execute(app,"git",["-c","core.hooksPath=/dev/null","checkout","--detach",AI_REVISION]);
 let transaction;
 try{
  if(execute(app,"git",["rev-parse","HEAD"],{capture:true})!==AI_REVISION)throw Error("AI_UPDATE_HEAD_MISMATCH");
  execute(app,process.execPath,["scripts/prepare-gitplog-migration.cjs","check-lock","."]);
  for(const name of changes.filter(p=>/\.(?:js|cjs|mjs)$/.test(p)))execute(app,process.execPath,["--check",name]);
  transaction=beginPackage(app,execute);
  verifyAuth(app,auth);
  if(JSON.stringify(inventory(auth))!==JSON.stringify(before))throw Error("AI_UPDATE_AUTH_CHANGED");
 }catch{
  if(transaction)transaction.rollback();
  execute(app,"git",["-c","core.hooksPath=/dev/null","checkout","--detach",current]);
  if(execute(app,"git",["rev-parse","HEAD"],{capture:true})!==current)throw Error("AI_UPDATE_ROLLBACK_FAILED");
  throw Error("AI_UPDATE_CHECK_FAILED_ROLLED_BACK");
 }
 transaction.commit();
 console.log("[GITPLOG] DISTUBE_VERSION_OK "+DISTUBE_VERSION);
 console.log("[GITPLOG] AI_UPDATE_OK "+AI_REVISION);
}
// The bot name is mutable runtime data, not executable code. Permit only
// the exact tracked, unstaged modification and validate the existing file.
function validateRuntimeChanges(app,status){
 for(const line of status.split("\n").filter(Boolean)){
  if(line===" M src/config/config.js")continue;
  if(line!==" M src/config/bot-name.json")throw Error("LOCAL_CHANGES_PRESENT");
  const file=path.join(app,"src/config/bot-name.json");
  let fd;
  try{
   fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   const s=fs.fstatSync(fd);
   if(!s.isFile()||s.size<1||s.size>4096)throw Error("BOT_NAME_CONFIG_INVALID");
   const data=JSON.parse(fs.readFileSync(fd,"utf8"));
   if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).length!==1||!Object.hasOwn(data,"name")||typeof data.name!=="string"||!data.name.trim()||data.name.length>40||/[\r\n]/.test(data.name))throw Error("BOT_NAME_CONFIG_INVALID");
  }catch{throw Error("BOT_NAME_CONFIG_INVALID");}
  finally{if(fd!==undefined)fs.closeSync(fd);}
  console.log("[GITPLOG] CUSTOM_BOT_NAME_PRESERVED");
 }
}
function prepareInstall({root=__dirname,execute=run,ensureStopped=assertStopped,verifyAuth=checkAuthCopy,runtimeRevision=TARGET}={}){
 const dir=path.join(root,"runner-gitplog-a6350f2"),oldDir=path.join(root,"runner-candidate-5702786");
 assertMigrationContinuity(root,fs.existsSync(dir));
 if(Number(process.versions.node.split(".")[0])<24)throw Error("NODE_24_REQUIRED");
 ensureStopped(oldDir);ensureStopped(dir);
 if(fs.existsSync(dir)){
  assertDirectory(dir);
  if(execute(dir,"git",["rev-parse","HEAD"],{capture:true})!==runtimeRevision)throw Error("FETCH_MISMATCH");
  execute(dir,process.execPath,["scripts/prepare-gitplog-migration.cjs","check-lock","."]);
  validateRuntimeChanges(dir,execute(dir,"git",["status","--porcelain","--","package.json","package-lock.json","src","scripts","index.js","pairing-server.js"],{capture:true}));
  const auth=authDirectory(dir);validateAuthInventory(auth);verifyAuth(dir,auth);
  return;
 }
 if(runtimeRevision!==TARGET)throw Error("MENU_UPDATE_REQUIRES_MIGRATED_SESSION");
 const source=authDirectory(oldDir);
 validateAuthInventory(source);
 console.log("[GITPLOG] AUTH_SOURCE_CHECK START");
 const sourceInventory=inventory(source);
 console.log("[GITPLOG] AUTH_SOURCE_CHECK OK files="+sourceInventory.length+" bytes="+sourceInventory.reduce((n,x)=>n+x.size,0));
 const stage=fs.mkdtempSync(path.join(root,".runner-gitplog-install-"));
 let installed=false;
 try{
  execute(stage,"git",["init","-q"]);
  execute(stage,"git",["-c","core.hooksPath=/dev/null","fetch","--depth=1",REPO,TARGET]);
  if(execute(stage,"git",["rev-parse","FETCH_HEAD"],{capture:true})!==TARGET)throw Error("FETCH_MISMATCH");
  execute(stage,"git",["-c","core.hooksPath=/dev/null","checkout","--detach",TARGET]);
  execute(stage,process.execPath,["scripts/prepare-gitplog-migration.cjs","check-lock","."]);
  installDependencies(stage,oldDir,execute);
  execute(stage,process.execPath,["scripts/prepare-gitplog-migration.cjs","check-lock","."]);
  smokeNativeDependencies(stage,execute);
  execute(stage,process.execPath,["scripts/gitplog-auth-roundtrip.cjs"]);
  ensureStopped(oldDir);
  if(JSON.stringify(inventory(source))!==JSON.stringify(sourceInventory))throw Error("AUTH_SOURCE_CHANGED");
  console.log("[GITPLOG] AUTH_COPY_CHECK START");
  verifyAuth(stage,source);
  console.log("[GITPLOG] AUTH_COPY_CHECK OK");
  const parent=path.join(stage,"src/sessions");fs.mkdirSync(parent,{recursive:true,mode:0o700});assertDirectory(parent);
  const dest=path.join(stage,relativeAuth);
  const copied=copyAuth(source,dest);
  console.log("[GITPLOG] AUTH_COPY_OK files="+copied);
  verifyAuth(stage,dest);
  console.log("[GITPLOG] AUTH_DESTINATION_CHECK OK");
  const config=path.join(oldDir,"src/config/config.js"),s=fs.lstatSync(config);
  if(!s.isFile()||s.isSymbolicLink()||s.size>65536)throw Error("LOCAL_CONFIG_INVALID");
  fs.copyFileSync(config,path.join(stage,"src/config/config.js"));
  execute(stage,process.execPath,["--check","src/config/config.js"]);
  if(fs.existsSync(dir))throw Error("MIGRATION_DESTINATION_EXISTS");
  fs.renameSync(stage,dir);installed=true;
 }finally{if(!installed)fs.rmSync(stage,{recursive:true,force:true});}
 console.log("[GITPLOG] ISOLATED_INSTALL_OK "+TARGET);
}
function applyGitplogProfile(env){
 Object.assign(env,{RUNNER_SDK:"gitplog",RUNNER_GITPLOG_LIVE:"true",RUNNER_GITPLOG_LIVE_SESSION:"local-session-nova",RUNNER_ALTARE_PAIRING:"false",BOT_DEV_POLL_ACCEPTANCE:"false",BOT_DEV_POLL_NATIVE_BASELINE:"false"});
 return env;
}
function localPreflight(){
 const safeEnv={PATH:process.env.PATH||'/usr/bin:/bin',LANG:'C'};
 const check=(cmd,args)=>{const result=spawnSync(cmd,args,{env:safeEnv,encoding:'utf8',timeout:5000,stdio:['ignore','pipe','pipe']});return result.status===0;};
 const read=p=>{try{return fs.readFileSync(p,'utf8').trim();}catch{return null;}};
 const mib=n=>Math.floor(n/1048576);
 const disk=fs.statfsSync(__dirname);
 const memoryLimit=read('/sys/fs/cgroup/memory.max')||read('/sys/fs/cgroup/memory/memory.limit_in_bytes');
 const memoryCurrent=read('/sys/fs/cgroup/memory.current')||read('/sys/fs/cgroup/memory/memory.usage_in_bytes');
 const cpuQuota=read('/sys/fs/cgroup/cpu.max');
 const cpuInfo=read('/proc/cpuinfo')||'';
 const flags=['avx','avx2','fma','sse4_1'].filter(f=>new RegExp('(?:^|\\s)'+f+'(?:\\s|$)').test(cpuInfo));
 console.log('[LOCAL] arch='+process.arch+' os='+process.platform+' cpus='+os.availableParallelism()+' cpu_quota='+(cpuQuota&&/^(?:max|\\d+) \\d+$/.test(cpuQuota)?cpuQuota:'unknown'));
 console.log('[LOCAL] memory_limit_mib='+(memoryLimit&&/^\\d+$/.test(memoryLimit)?mib(Number(memoryLimit)):'unknown')+' memory_used_mib='+(memoryCurrent&&/^\\d+$/.test(memoryCurrent)?mib(Number(memoryCurrent)):'unknown')+' disk_free_mib='+mib(disk.bavail*disk.bsize));
 console.log('[LOCAL] cpu_flags='+flags.join(','));
 for(const [name,cmd,args] of [['python','python3',['--version']],['venv','python3',['-c','import venv']],['pip','python3',['-m','pip','--version']],['cmake','cmake',['--version']],['cxx','c++',['--version']],['make','make',['--version']],['ffmpeg','ffmpeg',['-version']],['ffprobe','ffprobe',['-version']]])console.log('[LOCAL] '+name+'='+check(cmd,args));
 console.log('[LOCAL] ALTARE_LOCAL_PREFLIGHT_COMPLETE (no model installed or inference run)');
}
// This release explicitly opts into text generation from locally recognized speech.
function applyLocalVoicePolicy(env,ready){
 env.BOT_LOCAL_VOICE_REPLY=ready?'true':'false';
 if(ready)env.BOT_LOCAL_TRANSCRIPTION='true';
 else delete env.BOT_LOCAL_TRANSCRIPTION;
 return env;
}
function summarizeAiRuntime(env){
 const keys={gemini:'GEMINI_API_KEY',openrouter:'OPENROUTER_API_KEY',nvidia:'NVIDIA_API_KEY',groq:'GROQ_API_KEY',claude:'ANTHROPIC_API_KEY'};
 const configured=p=>typeof env[keys[p]]==='string'&&env[keys[p]].trim().length>0;
 return {naturalDefaultChain:['gemini','openrouter','nvidia'].filter(configured),otherConfiguredTextProviders:['groq','claude'].filter(configured),localTranscription:env.BOT_LOCAL_TRANSCRIPTION==='true',localVoiceReply:env.BOT_LOCAL_VOICE_REPLY==='true',progressiveText:env.BOT_AI_PROGRESSIVE_TEXT==='true',personalization:env.BOT_AI_PERSONALIZED_REPLY!=='false',tts:env.BOT_VOICE_TTS!=='false'};
}

// Permanent supervisor: implementation bundled from the reviewed baseline.
// It never loads supervisor code from a mutable candidate checkout.
const PERMANENT_BASELINE="5a4e012d1762fb447b1c0045f160daeeeaf99b53";
const PERMANENT_BOOTSTRAP_PATHS=Object.freeze(["docs/altare-permanent-manager.md","scripts/altare-durable-release.cjs","scripts/altare-gitplog-launch.cjs","scripts/altare-permanent-launch.cjs","scripts/altare-reviewed-release.cjs","scripts/altare-supervisor-adapters.cjs","scripts/altare-supervisor-runtime.cjs","src/commands/owner/atualizar.js","src/commands/owner/checkupdate.js","src/commands/owner/diagnostico.js","src/commands/owner/logs.js","src/commands/owner/reiniciar.js","src/commands/owner/rollback.js","src/commands/owner/versao.js","src/core/connection.js","src/utils/altareAdmin.js","src/utils/altareReleasePreview.js","src/utils/altareReportTable.js","src/utils/altareSupervisorCommands.js","src/utils/altareSupervisorDelivery.js","src/utils/altareSupervisorProtocol.js","src/utils/altareUpdateProgress.js","src/utils/menus/dono.js","tests/altare-admin.test.js","tests/altare-bootstrap-integration.test.js","tests/altare-durable-release.test.js","tests/altare-gitplog-launch.test.js","tests/altare-group-maintenance.test.js","tests/altare-maintenance-aliases.test.js","tests/altare-permanent-launch.test.js","tests/altare-release-preview.test.js","tests/altare-reviewed-release.test.js","tests/altare-supervisor-adapters.test.js","tests/altare-supervisor-protocol.test.js","tests/altare-supervisor-runtime.test.js","tests/altare-update-progress.test.js"]);
const PERMANENT_BOOTSTRAP_FROM=Object.freeze({"9190ea7fa490c869110bb6d933bec5f0769f5ab1":["docs/altare-permanent-manager.md","scripts/altare-durable-release.cjs","scripts/altare-gitplog-launch.cjs","scripts/altare-permanent-launch.cjs","scripts/altare-reviewed-release.cjs","scripts/altare-supervisor-adapters.cjs","scripts/altare-supervisor-runtime.cjs","src/commands/owner/atualizar.js","src/commands/owner/checkupdate.js","src/commands/owner/diagnostico.js","src/commands/owner/logs.js","src/commands/owner/reiniciar.js","src/commands/owner/rollback.js","src/commands/owner/versao.js","src/core/connection.js","src/utils/altareAdmin.js","src/utils/altareReleasePreview.js","src/utils/altareReportTable.js","src/utils/altareSupervisorCommands.js","src/utils/altareSupervisorDelivery.js","src/utils/altareSupervisorProtocol.js","src/utils/altareUpdateProgress.js","src/utils/menus/dono.js","tests/altare-admin.test.js","tests/altare-bootstrap-integration.test.js","tests/altare-durable-release.test.js","tests/altare-gitplog-launch.test.js","tests/altare-group-maintenance.test.js","tests/altare-maintenance-aliases.test.js","tests/altare-permanent-launch.test.js","tests/altare-release-preview.test.js","tests/altare-reviewed-release.test.js","tests/altare-supervisor-adapters.test.js","tests/altare-supervisor-protocol.test.js","tests/altare-supervisor-runtime.test.js","tests/altare-update-progress.test.js"],"2dfee7e401026e3d9a90b4b1daf582bfa83724a7":["docs/altare-permanent-manager.md","scripts/altare-durable-release.cjs","scripts/altare-permanent-launch.cjs","scripts/altare-reviewed-release.cjs","src/commands/owner/checkupdate.js","src/commands/owner/diagnostico.js","src/commands/owner/logs.js","src/commands/owner/reiniciar.js","src/commands/owner/rollback.js","src/commands/owner/versao.js","src/utils/altareAdmin.js","src/utils/altareReleasePreview.js","src/utils/altareReportTable.js","src/utils/altareSupervisorCommands.js","src/utils/altareSupervisorDelivery.js","src/utils/altareSupervisorProtocol.js","src/utils/altareUpdateProgress.js","src/utils/menus/dono.js","tests/altare-bootstrap-integration.test.js","tests/altare-group-maintenance.test.js","tests/altare-maintenance-aliases.test.js","tests/altare-permanent-launch.test.js","tests/altare-release-preview.test.js"],"1005140edec24834b15b6fdbcbd551befcaa6241":["docs/altare-permanent-manager.md","scripts/altare-durable-release.cjs","scripts/altare-permanent-launch.cjs","scripts/altare-reviewed-release.cjs","tests/altare-bootstrap-integration.test.js"]});
function permanentBootstrapPlan(current){
 if(!Object.hasOwn(PERMANENT_BOOTSTRAP_FROM,current))return null;
 return permanentModule("reviewed").validatePlan({schema:1,revision:PERMANENT_BASELINE,from:{[current]:PERMANENT_BOOTSTRAP_FROM[current]}});
}
const PERMANENT_MODULES={
"reviewed":function(module,exports,require){
"use strict";
// Reviewed release policy for the permanent supervisor. No WhatsApp input
// controls the repository, ref, command, path, or subprocess arguments.
const REPO="https://github.com/runnerbot1122-dev/runner-bot.git";
const PLAN_URL="https://raw.githubusercontent.com/runnerbot1122-dev/runner-bot/main/releases/altare-approved.json";
const SHA=/^[a-f0-9]{40}$/;
const MAX_PATHS=250;
function fail(code){return Object.assign(Error(code),{code});}
function safePath(p){
 if(typeof p!=="string"||p.length>240||!/^[-A-Za-z0-9_./]+$/.test(p)||p.split("/").some(s=>!s||s==="."||s===".."))return false;
 // Version 1 supports code-only releases. Mutable settings, sessions, credentials,
 // package manifests and database state are never checked out by this engine.
 if(p==="releases/altare-approved.json"||dependencyPath(p))return true;
 return /^(?:src\/(?:commands|utils|core)\/|tests\/|scripts\/|docs\/|\.github\/workflows\/|packages\/|figurinha-com-som\/)[-A-Za-z0-9_./]+$/.test(p)
   && !/(?:^|\/)(?:node_modules|sessions|database|storage|config|\.git)(?:\/|$)/i.test(p)
   && !/(?:^|\/)(?:package(?:-lock)?\.json|\.env(?:\..*)?|creds\.json)$/i.test(p)
   && /\.(?:js|cjs|mjs|json|md|yml|yaml)$/.test(p);
}
function validatePlan(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join(",")!=="from,revision,schema"||value.schema!==1||(typeof value.revision!=="string"||!SHA.test(value.revision))||!value.from||typeof value.from!=="object"||Array.isArray(value.from))throw fail("RELEASE_PLAN_INVALID");
 const entries=Object.entries(value.from);
 if(!entries.length||entries.length>30)throw fail("RELEASE_PLAN_INVALID");
 const from=Object.create(null);
 for(const [sha,paths] of entries){
  if(!SHA.test(sha)||sha===value.revision||!Array.isArray(paths)||!paths.length||paths.length>MAX_PATHS||paths.some(p=>!safePath(p))||new Set(paths).size!==paths.length)throw fail("RELEASE_SCOPE_INVALID");
  if(paths.some(dependencyPath)&&!(sha===DEPENDENCY_FROM&&value.revision===DEPENDENCY_TO&&exactDependencyScope(sha,value.revision,paths)))throw fail("RELEASE_DEPENDENCY_SCOPE_INVALID");
  from[sha]=Object.freeze([...paths].sort());
 }
 return Object.freeze({schema:1,revision:value.revision,from:Object.freeze(from)});
}
async function readApprovedPlan({request=fetch}={}){
 const response=await request(PLAN_URL,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{Accept:"application/json","User-Agent":"Altare-Release-Manager/1.0"}});
 if(!response.ok||!response.body)throw fail("RELEASE_PLAN_UNAVAILABLE");
 const reader=response.body.getReader(),chunks=[];
 let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)throw fail("RELEASE_PLAN_TOO_LARGE");chunks.push(Buffer.from(value));}
 }finally{await reader.cancel().catch(()=>{});}
 let parsed;try{parsed=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{throw fail("RELEASE_PLAN_INVALID");}
 return validatePlan(parsed);
}
function exactDiff(raw,expected){
 const fields=String(raw).split("\0");if(fields.at(-1)==="")fields.pop();
 if(fields.length!==expected.length*2)throw fail("RELEASE_DIFF_MISMATCH");
 const paths=[];
 for(let i=0;i<fields.length;i+=2){if(!["A","M"].includes(fields[i])||!safePath(fields[i+1]))throw fail("RELEASE_DIFF_MISMATCH");paths.push(fields[i+1]);}
 if(JSON.stringify(paths.sort())!==JSON.stringify(expected))throw fail("RELEASE_DIFF_MISMATCH");
}
function assertRegularTree(raw,expected){
 const entries=String(raw).split("\0").filter(Boolean);
 const paths=entries.map(line=>{
  const m=/^(100644|100755) blob [a-f0-9]{40}\t(.+)$/.exec(line);
  if(!m||!safePath(m[2]))throw fail("RELEASE_TREE_INVALID");
  return m[2];
 });
 if(JSON.stringify(paths.sort())!==JSON.stringify(expected))throw fail("RELEASE_TREE_INVALID");
}
// Parent supervisor must stop the app and provide the existing lock/auth checks.
// Checkout and rollback never use --force, reset --hard, clean, or npm install.
function applyReviewedRelease({plan,git,ensureStopped,validate}){
 const approved=validatePlan(plan);
 if(typeof git!=="function"||typeof ensureStopped!=="function"||typeof validate!=="function")throw fail("RELEASE_SUPERVISOR_REQUIRED");
 ensureStopped();
 const before=git(["rev-parse","HEAD"]);
 if(!SHA.test(before))throw fail("RELEASE_INSTALLED_UNKNOWN");
 if(before===approved.revision)return {status:"current",revision:before};
 const paths=approved.from[before];
 if(!paths)throw fail("RELEASE_BASE_NOT_APPROVED");
 const statusArgs=["status","--porcelain","--untracked-files=all","--",...paths,"package.json","package-lock.json"];
 if(git(statusArgs))throw fail("RELEASE_LOCAL_CHANGES");
 git(["-c","core.hooksPath=/dev/null","fetch","--depth=1",REPO,approved.revision]);
 if(git(["rev-parse","FETCH_HEAD"])!==approved.revision)throw fail("RELEASE_FETCH_MISMATCH");
 exactDiff(git(["diff","--name-status","--no-renames","-z",before,approved.revision,"--"]),paths);
 assertRegularTree(git(["ls-tree","-z",approved.revision,"--",...paths]),paths);
 ensureStopped();
 if(git(statusArgs))throw fail("RELEASE_LOCAL_CHANGES");
 try{
  git(["-c","core.hooksPath=/dev/null","checkout","--no-overwrite-ignore","--detach",approved.revision]);
  if(git(["rev-parse","HEAD"])!==approved.revision)throw fail("RELEASE_HEAD_MISMATCH");
  validate({revision:approved.revision,paths});
  return {status:"updated",revision:approved.revision,previous:before};
 }catch{
  ensureStopped();
  if(git(["rev-parse","HEAD"])!==before)git(["-c","core.hooksPath=/dev/null","checkout","--no-overwrite-ignore","--detach",before]);
  if(git(["rev-parse","HEAD"])!==before||git(statusArgs))throw fail("RELEASE_ROLLBACK_FAILED");
  validate({revision:before,paths:[]});
  throw fail("RELEASE_VALIDATION_ROLLED_BACK");
 }
}
module.exports={PLAN_URL,REPO,safePath,validatePlan,readApprovedPlan,exactDiff,assertRegularTree,applyReviewedRelease};

},
"durable":function(module,exports,require){
"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {safePath,validatePlan,applyReviewedRelease}=require("./altare-reviewed-release.cjs");
const SHA=/^[a-f0-9]{40}$/;
function fail(code){return Object.assign(Error(code),{code});}
const isSha=s=>typeof s==="string"&&SHA.test(s);
function validateState(s){
 if(!s||typeof s!=="object"||Object.keys(s).sort().join(",")!=="active,pending,previous,schema"||s.schema!==1||!isSha(s.active)||!(s.previous===null||isSha(s.previous)&&s.previous!==s.active))throw fail("RELEASE_STATE_INVALID");
 if(s.pending!==null){
  const p=s.pending;
  if(!p||Object.keys(p).sort().join(",")!=="from,to"||p.from!==s.active||!isSha(p.to)||p.to===p.from)throw fail("RELEASE_STATE_INVALID");
 }
 return {schema:1,active:s.active,previous:s.previous,pending:s.pending&&{from:s.pending.from,to:s.pending.to}};
}
function createStateStore(root){
 if(!path.isAbsolute(root))throw fail("RELEASE_STATE_ROOT");
 const file=path.join(root,".altare-permanent-state.json");
 function read(){
  let fd;
  try{fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);}
  catch(e){if(e.code==="ENOENT")return null;throw fail("RELEASE_STATE_INVALID");}
  try{
   const st=fs.fstatSync(fd);
   if(!st.isFile()||st.size>2048||(st.mode&0o077)!==0)throw fail("RELEASE_STATE_INVALID");
   return validateState(JSON.parse(fs.readFileSync(fd,"utf8")));
  }catch{throw fail("RELEASE_STATE_INVALID");}finally{fs.closeSync(fd);}
 }
 function write(value){
  const s=validateState(value),tmp=file+"."+randomUUID()+".tmp";
  let fd;
  try{
   fd=fs.openSync(tmp,"wx",0o600);
   fs.writeFileSync(fd,JSON.stringify(s)+"\n");
   fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
   fs.renameSync(tmp,file);
   const d=fs.openSync(root,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY);
   try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
  }finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(tmp);}catch(e){if(e.code!=="ENOENT")throw e;}}
  return s;
 }
 return {read,write};
}
function changedPaths(raw){
 const f=String(raw).split("\0");if(f.at(-1)==="")f.pop();
 if(f.length%2||f.length>500)throw fail("RELEASE_DIFF_MISMATCH");
 const seen=new Set();
 for(let i=0;i<f.length;i+=2){
  const op=f[i],p=f[i+1];
  if(!["A","M","D"].includes(op)||!safePath(p)||seen.has(p))throw fail("RELEASE_DIFF_MISMATCH");
  seen.add(p);
 }
 return [...seen].sort();
}
function verifyTree(git,target,paths){
 if(!paths.length)return;
 const found=new Set();
 for(const line of String(git(["ls-tree","-z",target,"--",...paths])).split("\0").filter(Boolean)){
  const m=/^(100644|100755) blob [a-f0-9]{40}\t(.+)$/.exec(line);
  if(!m||!paths.includes(m[2])||found.has(m[2]))throw fail("RELEASE_TREE_INVALID");
  found.add(m[2]);
 }
 // The tree may omit files that are being removed by rollback. Exact diff
 // above determines those paths; never accept a symlink or gitlink.
}
function createDurableRelease({store,git,ensureStopped,validate,checkWorkingTree=()=>{},log=()=>{}}){
 if(!store||[git,ensureStopped,validate,checkWorkingTree,log].some(f=>typeof f!=="function"))throw fail("RELEASE_ADAPTER_REQUIRED");
 const head=()=>{const s=git(["rev-parse","HEAD"]);if(!isSha(s))throw fail("RELEASE_INSTALLED_UNKNOWN");return s;};
 const state=()=>{const s=store.read();if(!s)throw fail("RELEASE_STATE_MISSING");return validateState(s);};
 function check(paths=[]){ensureStopped();checkWorkingTree();if(git(["status","--porcelain","--untracked-files=all","--",...paths,"package.json","package-lock.json"]))throw fail("RELEASE_LOCAL_CHANGES");}
 function restoreCode(target,from){
  if(head()!==from||!isSha(target))throw fail("RELEASE_HEAD_MISMATCH");
  const paths=changedPaths(git(["diff","--name-status","--no-renames","-z",from,target,"--"]));
  if(!paths.length)throw fail("RELEASE_DIFF_MISMATCH");
  if(paths.some(dependencyPath)&&!exactDependencyScope(from,target,paths))throw fail("RELEASE_DEPENDENCY_SCOPE_INVALID");
  verifyTree(git,target,paths);check(paths);
  git(["-c","core.hooksPath=/dev/null","checkout","--no-overwrite-ignore","--detach",target]);
  if(head()!==target)throw fail("RELEASE_HEAD_MISMATCH");
  validate({revision:target,paths:paths.filter(p=>String(git(["ls-tree","-z",target,"--",p])).length>0)});
 }
 function initialize(baseline){
  if(!isSha(baseline))throw fail("RELEASE_BASE_INVALID");
  let s=store.read();
  if(!s){if(head()!==baseline)throw fail("RELEASE_BASE_NOT_APPROVED");check();validate({revision:baseline,paths:[]});s=store.write({schema:1,active:baseline,previous:null,pending:null});}
  s=validateState(s);
  if(s.pending){
   const current=head();
   if(current!==s.active){
    if(current!==s.pending.to)throw fail("SUPERVISOR_RECOVERY_UNKNOWN_HEAD");
    restoreCode(s.active,current);
   }else{check();validate({revision:current,paths:[]});}
   s=store.write({...s,pending:null});log("INTERRUPTED_RELEASE_RECOVERED");
  }
  if(head()!==s.active)throw fail("RELEASE_HEAD_MISMATCH");
  return s.active;
 }
 function begin(target){
  const s=state();
  if(s.pending||head()!==s.active||!isSha(target)||target===s.active)throw fail("RELEASE_STATE_MISMATCH");
  check();
  store.write({...s,pending:{from:s.active,to:target}});
  return s;
 }
 function apply(plan){
  const p=validatePlan(plan),s=state();
  if(!Object.hasOwn(p.from,s.active))throw fail("RELEASE_BASE_NOT_APPROVED");
  begin(p.revision);
  return applyReviewedRelease({plan:p,git,ensureStopped,validate});
 }
 function restore(target,from){
  let s=state();
  if(head()!==from)throw fail("RELEASE_HEAD_MISMATCH");
  if(s.pending){
   if(target!==s.active||from!==s.pending.to)throw fail("RELEASE_ROLLBACK_NOT_APPROVED");
   restoreCode(target,from);
   store.write({...s,pending:null});
   return;
  }
  if(s.active!==from||s.previous!==target)throw fail("RELEASE_ROLLBACK_NOT_APPROVED");
  s=begin(target);
  restoreCode(target,from);
 }
 function readPrevious(){const s=state();return s.previous?{current:s.active,previous:s.previous}:null;}
 function writePrevious(pair){
  const s=state();
  if(!s.pending||pair.current!==s.pending.to||pair.previous!==s.active||head()!==pair.current)throw fail("RELEASE_STATE_MISMATCH");
  store.write({schema:1,active:pair.current,previous:pair.previous,pending:null});
 }
 // A failed apply can leave HEAD unchanged or have already rolled back.
 // Clear the pending transaction only after the old process is verified ready.
 function settleRecovered(revision){
  const s=state();
  if(s.pending&&s.active===revision&&head()===revision)store.write({...s,pending:null});
 }
 return {initialize,apply,restore,readPrevious,writePrevious,settleRecovered,readRevision:head};
}
module.exports={createStateStore,createDurableRelease,validateState,changedPaths};

},
"runtime":function(module,exports,require){
"use strict";
const {validatePlan}=require("./altare-reviewed-release.cjs");
const SHA=/^[a-f0-9]{40}$/;
function fail(code){return Object.assign(Error(code),{code});}
function validSha(value){return typeof value==="string"&&SHA.test(value);}
function createSupervisorRuntime({readPlan,readRevision,apply,restore,launch,stop,waitReady,publish=async()=>{},journal,readPrevious=async()=>null,writePrevious=async()=>{},readSubject=async()=>"",settleRecovered=async()=>{}}){
 for(const f of [readPlan,readRevision,apply,restore,launch,stop,waitReady,publish,readPrevious,writePrevious,readSubject,settleRecovered])if(typeof f!=="function")throw fail("SUPERVISOR_ADAPTER_REQUIRED");
 if(typeof journal?.add!=="function")throw fail("SUPERVISOR_JOURNAL_REQUIRED");
 let child=null,revision=null,ready=false,busy=false;
 const approvedJobs=new WeakSet();
 const revisionOf=async()=>{const v=await readRevision();if(!validSha(v))throw fail("RELEASE_INSTALLED_UNKNOWN");return v;};
 async function halt(){
  if(!child){ready=false;return;}
  const running=child;ready=false;
  // Adapter must resolve only after graceful exit AND process disappearance.
  await stop(running);
  if(child!==running)throw fail("SUPERVISOR_CHILD_CHANGED");
  child=null;
 }
 async function boot(expected){
  if(child)throw fail("SUPERVISOR_CHILD_ALREADY_RUNNING");
  if(await revisionOf()!==expected)throw fail("RELEASE_HEAD_MISMATCH");
  ready=false;revision=expected;
  journal.add("boot");
  child=await launch(expected);
  if(!child)throw fail("SUPERVISOR_CHILD_START_FAILED");
  const observed=await waitReady(child,expected);
  if(observed?.ready!==true||observed.revision!==expected)throw fail("SUPERVISOR_READY_MISMATCH");
  if(await revisionOf()!==expected)throw fail("RELEASE_HEAD_MISMATCH");
  ready=true;journal.add("ready");
 }
 async function start(){
  if(busy||child)throw fail("SUPERVISOR_BUSY");
  busy=true;
  try{await boot(await revisionOf());}
  catch(e){await halt();throw e;}
  finally{busy=false;}
 }
 async function prepare(action){
  if(busy||!ready||!child)throw fail("SUPERVISOR_BUSY");
  const current=await revisionOf();
  if(current!==revision)throw fail("RELEASE_HEAD_MISMATCH");
  let job;
  if(action==="update"){
   const plan=validatePlan(await readPlan());
   if(plan.revision===current)throw fail("RELEASE_ALREADY_CURRENT");
   if(!Object.hasOwn(plan.from,current))throw fail("RELEASE_BASE_NOT_APPROVED");
   job=Object.freeze({action,before:current,target:plan.revision,plan});
  }else if(action==="rollback"){
   const previous=await readPrevious();
   if(!previous||!validSha(previous.previous)||previous.current!==current||previous.previous===current)throw fail("NO_PREVIOUS_RELEASE");
   job=Object.freeze({action,before:current,target:previous.previous});
  }else if(action==="restart")job=Object.freeze({action,before:current,target:current});
  else throw fail("INVALID_REQUEST");
  approvedJobs.add(job);return job;
 }
 async function notify(receipt,outcome){
  if(!receipt||!ready||!child)return;
  try{await publish(child,receipt,outcome);}catch{/* Messaging failure does not invalidate healthy code. */}
 }
 async function execute(action,job,receipt){
  if(!job||!approvedJobs.has(job)||job.action!==action)throw fail("SUPERVISOR_JOB_INVALID");
  approvedJobs.delete(job);
  if(busy||!ready||!child)throw fail("SUPERVISOR_BUSY");
  busy=true;
  try{
   if(await revisionOf()!==job.before||revision!==job.before)throw fail("RELEASE_HEAD_MISMATCH");
   // Never begin a checkout when the old process has not shut down cleanly.
   await halt();
   try{
    if(action==="update")await apply(job.plan);
    if(action==="rollback")await restore(job.target,job.before);
    await boot(job.target);
    if(action!=="restart")await writePrevious({current:job.target,previous:job.before});
   }catch{
    // Stop candidate before restoring the previously running revision.
    await halt();
    const actual=await revisionOf();
    if(actual!==job.before){
     if(actual!==job.target)throw fail("SUPERVISOR_RECOVERY_UNKNOWN_HEAD");
     await restore(job.before,actual);
    }
    await boot(job.before);
    await settleRecovered(job.before);
    if(action!=="restart")journal.add(action+"_failed");
    await notify(receipt,{ready:true,applied:false,revision:job.before});
    return {status:"recovered",revision:job.before};
   }
   if(action!=="restart")journal.add(action+"_applied");
   let subject="";try{subject=String(await readSubject(job.target)).slice(0,240);}catch{}
   await notify(receipt,{ready:true,applied:action==="update",revision:job.target,subject});
   return {status:action==="restart"?"restarted":"applied",revision:job.target};
  }finally{busy=false;}
 }
 async function close(){if(busy)throw fail("SUPERVISOR_BUSY");busy=true;try{await halt();}finally{busy=false;}}
 return {start,prepare,execute,close,status:()=>({revision,ready,busy,running:Boolean(child)})};
}
module.exports={createSupervisorRuntime};

},
"adapters":function(module,exports,require){
"use strict";
const {spawn}=require("node:child_process");
const {setTimeout:sleep}=require("node:timers/promises");
const {randomUUID}=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const VERSION="altare-manager-v1";
const SHA=/^[a-f0-9]{40}$/;
function fail(code){return Object.assign(Error(code),{code});}
function createProcessAdapter({root,env,attach,ensureStopped,spawnChild=spawn,request=fetch,readyTimeout=90000,stopTimeout=50000,clock=Date.now,wait=sleep,log=()=>{}}){
 if(!path.isAbsolute(root)||typeof attach!=="function"||typeof ensureStopped!=="function")throw fail("SUPERVISOR_ADAPTER_REQUIRED");
 const states=new WeakMap();
 let active=null;
 function stateFor(child){const s=states.get(child);if(!s)throw fail("SUPERVISOR_CHILD_UNKNOWN");return s;}
 function launch(revision){
  if(!SHA.test(revision)||active)throw fail("SUPERVISOR_LAUNCH_REFUSED");
  ensureStopped();
  const child=spawnChild(process.execPath,["index.js"],{cwd:root,env:{...env,BOT_BUILD_COMMIT:revision,RUNNER_SUPERVISOR:"true"},stdio:["ignore","inherit","inherit","ipc"]});
  const state={revision,exited:false,code:null,ready:false,control:null};
  states.set(child,state);active=child;
  child.once("error",()=>{state.exited=true;state.code=-1;if(active===child)active=null;state.control?.close();});
  child.once("exit",(code)=>{state.exited=true;state.code=code;if(active===child)active=null;state.control?.close();});
  const onMessage=m=>{
   if(m?.protocol===VERSION&&m.kind==="ready"&&m.revision===revision&&Object.keys(m).length===3)state.ready=true;
  };
  child.on("message",onMessage);
  try{state.control=attach(child);}catch{child.kill("SIGTERM");throw fail("SUPERVISOR_ATTACH_FAILED");}
  return child;
 }
 async function stop(child){
  const s=stateFor(child);
  if(!s.exited){
   if(active!==child)throw fail("SUPERVISOR_CHILD_CHANGED");
   child.kill("SIGTERM");
   const end=clock()+stopTimeout;
   while(!s.exited&&clock()<end)await wait(100);
   if(!s.exited)throw fail("SUPERVISOR_STOP_TIMEOUT");
   if(s.code!==0)throw fail("SUPERVISOR_SHUTDOWN_INCOMPLETE");
  }
  ensureStopped();
 }
 async function waitReady(child,revision){
  const s=stateFor(child),end=clock()+readyTimeout;
  if(s.revision!==revision)throw fail("SUPERVISOR_READY_MISMATCH");
  while(clock()<end){
   if(s.exited||active!==child)throw fail("SUPERVISOR_CHILD_EXITED");
   if(s.ready){
    try{
     const r=await request("http://127.0.0.1:27906/api/ready",{redirect:"error",signal:AbortSignal.timeout(2000)});
     if(r.ok&&await r.text()==='{"status":"ok","mode":"live"}'&&!s.exited&&active===child)return {ready:true,revision};
    }catch{}
   }
   await wait(500);
  }
  throw fail("SUPERVISOR_READY_TIMEOUT");
 }
 async function publish(child,receipt,outcome){
  const s=stateFor(child);
  if(!s.ready||s.exited||active!==child||outcome?.revision!==s.revision||outcome.ready!==true||typeof outcome.applied!=="boolean")throw fail("SUPERVISOR_NOT_READY");
  const id=randomUUID();
  await new Promise((resolve,reject)=>{
   let timer;
   const cleanup=()=>{clearTimeout(timer);child.removeListener("message",onMessage);child.removeListener("exit",onExit);};
   const onExit=()=>{cleanup();reject(fail("SUPERVISOR_CHILD_EXITED"));};
   const onMessage=m=>{if(m?.protocol!==VERSION||m.kind!=="delivery_ack"||m.id!==id)return;cleanup();m.ok===true?resolve():reject(fail("SUPERVISOR_DELIVERY_FAILED"));};
   child.on("message",onMessage);child.once("exit",onExit);
   timer=setTimeout(()=>{cleanup();reject(fail("SUPERVISOR_DELIVERY_TIMEOUT"));},15000);
   try{child.send({protocol:VERSION,kind:"delivery",id,receipt,outcome},e=>{if(e){cleanup();reject(fail("SUPERVISOR_DELIVERY_FAILED"));}});}catch{cleanup();reject(fail("SUPERVISOR_DELIVERY_FAILED"));}
  });
  log("UPDATE_NOTIFICATION_SUBMITTED");
 }
 return {launch,stop,waitReady,publish};
}
function createRevisionStore(root){
 const file=path.join(root,".altare-manager-previous.json");
 function valid(v){return v&&Object.keys(v).sort().join(",")==="current,previous"&&typeof v.current==="string"&&typeof v.previous==="string"&&SHA.test(v.current)&&SHA.test(v.previous)&&v.current!==v.previous;}
 async function readPrevious(){
  let fd;
  try{fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);}
  catch(e){if(e.code==="ENOENT")return null;throw fail("REVISION_STORE_INVALID");}
  try{
   const st=fs.fstatSync(fd);
   if(!st.isFile()||st.size>1024||(st.mode&0o077)!==0)throw fail("REVISION_STORE_INVALID");
   const v=JSON.parse(fs.readFileSync(fd,"utf8"));
   if(!valid(v))throw fail("REVISION_STORE_INVALID");
   return v;
  }catch{throw fail("REVISION_STORE_INVALID");}finally{fs.closeSync(fd);}
 }
 async function writePrevious(v){
  if(!valid(v))throw fail("REVISION_STORE_INVALID");
  const temp=file+"."+randomUUID()+".tmp";
  let fd;
  try{fd=fs.openSync(temp,"wx",0o600);fs.writeFileSync(fd,JSON.stringify(v)+"\n");fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(temp,file);}
  finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(temp);}catch(e){if(e.code!=="ENOENT")throw e;}}
 }
 return {readPrevious,writePrevious};
}
module.exports={createProcessAdapter,createRevisionStore};

},
"protocol":function(module,exports,require){
"use strict";
const {randomUUID}=require("node:crypto");
const VERSION="altare-manager-v1";
const ACTIONS=new Set(["update","rollback","restart","logs"]);
const ID=/^[a-f0-9-]{36}$/;
const ERROR=/^[A-Z0-9_]{1,64}$/;
const EVENT=new Set(["boot","ready","update_requested","rollback_requested","restart_requested","update_applied","rollback_applied","update_refused","update_failed","rollback_failed","child_exited"]);
function fail(code){return Object.assign(Error(code),{code});}
function isId(v){return typeof v==="string"&&ID.test(v);}
function shape(m,keys){return m&&typeof m==="object"&&!Array.isArray(m)&&Object.keys(m).sort().join(",")===keys.split(",").sort().join(",");}
function validReceipt(r){
 if(!r||r.fromMe!==true||typeof r.remoteJid!=="string"||typeof r.id!=="string"||! /^[A-Za-z0-9_-]{1,128}$/.test(r.id))return false;
 if(shape(r,"remoteJid,id,fromMe"))return /^[0-9]+@(s\.whatsapp\.net|lid)$/.test(r.remoteJid);
 return shape(r,"remoteJid,id,fromMe,actor")&&/^\d+(?:-\d+)?@g\.us$/.test(r.remoteJid)&&typeof r.actor==="string"&&/^\d+(?::\d+)?@(s\.whatsapp\.net|c\.us|lid)$/.test(r.actor);
}
function errorCode(e){return typeof e?.code==="string"&&ERROR.test(e.code)?e.code:"SUPERVISOR_ERROR";}
function createJournal({clock=()=>new Date().toISOString(),limit=20}={}){
 const items=[];
 return {add(event){if(!EVENT.has(event))throw fail("INVALID_EVENT");items.push({time:clock(),event});if(items.length>limit)items.shift();},list(){return items.map(x=>({...x}));}};
}
function attachSupervisor({child,prepare,execute,journal=createJournal(),clock=Date.now,ttl=30000}){
 if(!child||typeof prepare!=="function"||typeof execute!=="function")throw fail("SUPERVISOR_REQUIRED");
 let pending=null,checking=false,running=false,closed=false;
 const send=m=>{if(closed||!child.connected)return;try{child.send({...m,protocol:VERSION},()=>{});}catch{}};
 const reply=(id,body)=>send({id,...body});
 const reject=(id,code)=>reply(id,{ok:false,code});
 const expire=()=>{if(pending&&clock()>=pending.until)pending=null;};
 async function handle(m){
  if(closed||m?.protocol!==VERSION||!isId(m.id))return;
  expire();
  if(m.kind==="prepare"&&shape(m,"protocol,id,kind,action")&&ACTIONS.has(m.action)){
   if(m.action==="logs"){reply(m.id,{ok:true,events:journal.list()});return;}
   if(checking||pending||running){reject(m.id,"SUPERVISOR_BUSY");return;}
   checking=true;
   try{
    const data=await prepare(m.action);
    if(closed)return;
    const ticket=randomUUID();
    pending={action:m.action,ticket,data,until:clock()+ttl};
    reply(m.id,{ok:true,ticket});
   }catch(e){reject(m.id,errorCode(e));}
   finally{checking=false;}
   return;
  }
  if(m.kind==="commit"&&(shape(m,"protocol,id,kind,ticket")||shape(m,"protocol,id,kind,ticket,receipt"))&&isId(m.ticket)){
   if(!pending||pending.ticket!==m.ticket||running){reject(m.id,"INVALID_TICKET");return;}
   if(Object.hasOwn(m,"receipt")&&(pending.action!=="update"||!validReceipt(m.receipt))){reject(m.id,"INVALID_RECEIPT");return;}
   const job=pending;pending=null;running=true;
   journal.add(job.action+"_requested");
   reply(m.id,{ok:true});
   try{await execute(job.action,job.data,m.receipt);}
   catch(e){if(job.action==="update"||job.action==="rollback")journal.add(job.action+"_failed");}
   finally{running=false;}
   return;
  }
  reject(m.id,"INVALID_REQUEST");
 }
 const listener=m=>{void handle(m).catch(()=>{});};
 child.on("message",listener);
 const close=()=>{closed=true;pending=null;child.removeListener("message",listener);child.removeListener("disconnect",close);};
 child.once("disconnect",close);
 return {close,journal};
}
function createClient({channel=process,timeout=20000}={}){
 function request(kind,fields){
  if(!channel.connected||typeof channel.send!=="function")return Promise.reject(fail("SUPERVISOR_UNAVAILABLE"));
  const id=randomUUID();
  return new Promise((resolve,reject)=>{
   let timer;
   const cleanup=()=>{clearTimeout(timer);channel.removeListener("message",onMessage);channel.removeListener("disconnect",onDisconnect);};
   const onDisconnect=()=>{cleanup();reject(fail("SUPERVISOR_UNAVAILABLE"));};
   const onMessage=m=>{
    if(m?.protocol!==VERSION||m.id!==id)return;
    cleanup();
    if(m.ok===true)resolve(m);
    else reject(fail(typeof m.code==="string"&&ERROR.test(m.code)?m.code:"SUPERVISOR_ERROR"));
   };
   channel.on("message",onMessage);channel.once("disconnect",onDisconnect);
   timer=setTimeout(()=>{cleanup();reject(fail("SUPERVISOR_TIMEOUT"));},timeout);
   try{channel.send({protocol:VERSION,id,kind,...fields},err=>{if(err){cleanup();reject(fail("SUPERVISOR_UNAVAILABLE"));}});}
   catch{cleanup();reject(fail("SUPERVISOR_UNAVAILABLE"));}
  });
 }
 return {prepare(action){if(!ACTIONS.has(action))return Promise.reject(fail("INVALID_REQUEST"));return request("prepare",{action});},commit(ticket,receipt){if(!isId(ticket))return Promise.reject(fail("INVALID_TICKET"));if(receipt!==undefined&&!validReceipt(receipt))return Promise.reject(fail("INVALID_RECEIPT"));return request("commit",receipt===undefined?{ticket}:{ticket,receipt});}};
}
module.exports={VERSION,createJournal,attachSupervisor,createClient};

}
};
const permanentCache=new Map();
function permanentModule(name){
 if(permanentCache.has(name))return permanentCache.get(name).exports;
 if(!Object.hasOwn(PERMANENT_MODULES,name))throw Error("PERMANENT_MODULE_UNKNOWN");
 const module={exports:{}};
 permanentCache.set(name,module);
 const deps={"./altare-reviewed-release.cjs":"reviewed"};
 PERMANENT_MODULES[name](module,module.exports,id=>{
  if(Object.hasOwn(deps,id))return permanentModule(deps[id]);
  if(/^node:[a-z_/]+$/.test(id))return require(id);
  throw Error("PERMANENT_MODULE_IMPORT_REFUSED");
 });
 return module.exports;
}
function verifyNewDependency(app,execute=run){
 const lock=JSON.parse(fs.readFileSync(path.join(app,"package-lock.json"),"utf8"));
 const entries={"node_modules/btch-downloader":["4.1.26","sha512-072CvWf5EEbUb/UIVwKyW2H9vA3uR2PQlxajVGB0asCU1COxOz+/4phmR59VOuHFffM7Xrnb7vfvramsdjZ2BA=="],"node_modules/btch-downloader/node_modules/undici-types":["7.30.5","sha512-a7IeEusGkDAIezxBxsQW2NZLJrNtxPChjxarkNgU2st5aaIq1Ergu5s0NuU3yJE64bUrj92BGWSWFoCpEEHUng=="],"node_modules/lodash":["4.18.1","sha512-dMInicTPVE8d1e5otfwmmjlxkZoUpiVLwyeTdUsi/Caj/gfzzblBcCE5sRHV/AsjuCmxWrte2TNGSYuCeCq+0Q=="]};
 for(const [rel,[version,integrity]] of Object.entries(entries)){
  const item=lock.packages?.[rel];
  if(item?.version!==version||item.integrity!==integrity||item.hasInstallScript)throw Error("DEPENDENCY_LOCK_MISMATCH");
  let dir=app;for(const part of rel.split("/")){dir=path.join(dir,part);assertDirectory(dir);}
  const f=path.join(dir,"package.json"),st=fs.lstatSync(f);
  if(!st.isFile()||st.isSymbolicLink()||st.size>131072||JSON.parse(fs.readFileSync(f,"utf8")).version!==version)throw Error("DEPENDENCY_INSTALLED_MISMATCH");
 }
 execute(app,process.execPath,["-e","const m=require('btch-downloader'),s=require('yt-search');if(typeof s!=='function'||typeof m.youtube!=='function')throw Error('DEPENDENCY_EXPORTS');"],{timeout:15000});
}
function installNewDependency(root,app,execute=run){
 const dest=path.join(app,"node_modules","btch-downloader");
 assertDirectory(path.join(app,"node_modules"));
 if(fs.existsSync(dest)){verifyNewDependency(app,execute);return;}
 const stage=fs.mkdtempSync(path.join(root,".runner-dependency-stage-"));
 let moved=false;
 try{
  execute(stage,"git",["init","-q"]);
  execute(stage,"git",["-c","core.hooksPath=/dev/null","fetch","--depth=1",REPO,DEPENDENCY_TO]);
  if(execute(stage,"git",["rev-parse","FETCH_HEAD"],{capture:true})!==DEPENDENCY_TO)throw Error("DEPENDENCY_FETCH_MISMATCH");
  execute(stage,"git",["-c","core.hooksPath=/dev/null","checkout","--detach",DEPENDENCY_TO]);
  execute(stage,process.execPath,["scripts/prepare-gitplog-migration.cjs","check-lock","."]);
  installDependencies(stage,app,execute);
  verifyNewDependency(stage,execute);
  if(fs.existsSync(dest))throw Error("DEPENDENCY_DESTINATION_EXISTS");
  fs.renameSync(path.join(stage,"node_modules","btch-downloader"),dest);moved=true;
  verifyNewDependency(app,execute);
  console.log("[MANAGER] DEPENDENCY_INSTALL_OK");
 }catch(e){if(moved)fs.renameSync(dest,path.join(stage,"node_modules","btch-downloader"));throw e;}
 finally{fs.rmSync(stage,{recursive:true,force:true});}
}
function dependencyBootstrapPlan(current){
 if(current!==DEPENDENCY_FROM)return null;
 return permanentModule("reviewed").validatePlan({schema:1,revision:DEPENDENCY_TO,from:{[current]:DEPENDENCY_PATHS}});
}

function permanentRelease(root,{execute=run,ensureStopped=assertStopped,verifyAuth=checkAuthCopy,verifyPackage=verifyDistube,prepare=prepareInstall,upgradeLegacy=upgradeExistingAi,installDependency=installNewDependency}={}){
 const app=path.join(root,"runner-gitplog-a6350f2"),old=path.join(root,"runner-candidate-5702786");
 const {createStateStore,createDurableRelease}=permanentModule("durable");
 const store=createStateStore(root);
 const ensure=()=>{ensureStopped(old);ensureStopped(app);};
 const git=args=>execute(app,"git",args,{capture:true});
 const checkWorkingTree=()=>validateRuntimeChanges(app,git(["status","--porcelain","--","package.json","package-lock.json","src","scripts","index.js","pairing-server.js"]));
 function validate({revision,paths}){
  ensure();
  const auth=authDirectory(app),before=inventory(auth);
  if(revision===DEPENDENCY_TO)installDependency(root,app,execute);
  prepare({root,execute,ensureStopped,verifyAuth,runtimeRevision:revision});
  verifyPackage(app,execute);
  for(const name of paths.filter(p=>/\.(?:js|cjs|mjs)$/.test(p)))execute(app,process.execPath,["--check",name]);
  if(JSON.stringify(inventory(auth))!==JSON.stringify(before))throw Error("PERMANENT_AUTH_CHANGED");
 }
 const durable=createDurableRelease({store,git,ensureStopped:ensure,validate,checkWorkingTree,log:code=>console.log("[MANAGER] "+code)});
 function initialize(){
  ensure();
  if(!store.read()){
   let current=durable.readRevision();
   if(current!==PERMANENT_BASELINE&&!Object.hasOwn(PERMANENT_BOOTSTRAP_FROM,current)){
    upgradeLegacy({root,execute,ensureStopped,verifyAuth,verifyPackage});
    current=durable.readRevision();
    if(current!==AI_REVISION)throw Error("PERMANENT_BASE_UNKNOWN");
   }
   durable.initialize(current);
  }else durable.initialize(AI_REVISION);
  const current=durable.readRevision(),plan=dependencyBootstrapPlan(current)||permanentBootstrapPlan(current);
  let bootstrap=false;
  if(plan){
   try{
    durable.apply(plan);
    bootstrap=true;
   }catch(e){durable.initialize(AI_REVISION);throw e;}
  }
  return {revision:durable.readRevision(),bootstrap};
 }
 function confirmBootstrap(){
  const s=store.read();
  if(s?.active===DEPENDENCY_FROM&&s.pending?.from===DEPENDENCY_FROM&&s.pending?.to===DEPENDENCY_TO&&durable.readRevision()===DEPENDENCY_TO){store.write({schema:1,active:DEPENDENCY_TO,previous:DEPENDENCY_FROM,pending:null});return;}
  if(!s||!Object.hasOwn(PERMANENT_BOOTSTRAP_FROM,s.active)||s.pending?.from!==s.active||s.pending?.to!==PERMANENT_BASELINE||durable.readRevision()!==PERMANENT_BASELINE)throw Error("PERMANENT_BOOTSTRAP_STATE");
  // Do not offer a rollback to a superseded private-only bootstrap.
  const previous=s.active==="1005140edec24834b15b6fdbcbd551befcaa6241"?s.active:null;
  store.write({schema:1,active:PERMANENT_BASELINE,previous,pending:null});
 }
 return {durable,initialize,confirmBootstrap,ensure,git};
}
async function supervisePermanent({root,env,release,manager,initial}){
 const {createSupervisorRuntime}=permanentModule("runtime");
 const {createProcessAdapter}=permanentModule("adapters");
 const {createJournal,attachSupervisor}=permanentModule("protocol");
 const {readApprovedPlan}=permanentModule("reviewed");
 const journal=createJournal();
 let runtime,stopping=false,exitStarted=false;
 function terminate(code){
  if(exitStarted)return;
  manager.ensure();
  exitStarted=true;release();process.exit(code);
 }
 const adapter=createProcessAdapter({root:path.join(root,"runner-gitplog-a6350f2"),env,ensureStopped:manager.ensure,
  log:code=>console.log("[MANAGER] "+code),
  attach:child=>{
   const control=attachSupervisor({child,journal,
    prepare:action=>{if(stopping)throw Object.assign(Error("SUPERVISOR_STOPPING"),{code:"SUPERVISOR_STOPPING"});return runtime.prepare(action);},
    execute:async(action,job,receipt)=>{
     if(stopping)throw Error("SUPERVISOR_STOPPING");
     try{const result=await runtime.execute(action,job,receipt);console.log("[MANAGER] "+result.status+" "+result.revision);}
     catch(e){
      console.error("[MANAGER] OPERATION_FAILED");
      if(!runtime.status().ready){try{terminate(1);}catch{}}
      throw e;
     }
    }
   });
   const unexpected=()=>{if(!stopping&&!runtime.status().busy){journal.add("child_exited");try{terminate(1);}catch{console.error("[MANAGER] CHILD_STILL_RUNNING");}}};
   child.once("exit",unexpected);child.once("error",unexpected);
   return control;
  }
 });
 runtime=createSupervisorRuntime({readPlan:readApprovedPlan,readRevision:manager.durable.readRevision,apply:manager.durable.apply,restore:manager.durable.restore,
  readPrevious:manager.durable.readPrevious,writePrevious:manager.durable.writePrevious,settleRecovered:manager.durable.settleRecovered,
  readSubject:sha=>manager.git(["show","-s","--format=%s",sha]),journal,...adapter});
 const shutdown=async()=>{
  if(stopping)return;stopping=true;
  // Do not interrupt a live checkout; the durable record protects forced host stops.
  for(let n=0;n<120&&runtime.status().busy;n++)await new Promise(r=>setTimeout(r,500));
  try{await runtime.close();terminate(0);}
  catch{console.error("[MANAGER] GRACEFUL_STOP_INCOMPLETE");}
 };
 for(const signal of ["SIGINT","SIGTERM","SIGHUP"])process.on(signal,()=>{void shutdown();});
 try{
  await runtime.start();
  if(initial.bootstrap)manager.confirmBootstrap();
  console.log("[MANAGER] PERMANENT_READY "+initial.revision);
 }catch(e){
  // Initial migration has no compatible supervised previous child. Restore code
  // while stopped; the original launcher remains a separate recovery option.
  try{if(runtime.status().running&&!runtime.status().busy)await runtime.close();}catch{}
  try{manager.ensure();manager.durable.initialize(AI_REVISION);}catch{}
  throw e;
 }
}

async function main(release){
 const vaultConfig=readPrivate('.altare-preflight.env',vaultKeys);
 if(vaultKeys.some(k=>!vaultConfig[k]))throw Error('VAULT_CONFIG_MISSING');
 const live=readPrivate('.altare-live.env',optionalKeys);
 if(!['false','true'].includes(live.RUNNER_ALTARE_LIVE||'false')||!['false','true'].includes(live.RUNNER_ALTARE_PAIRING||'false'))throw Error('ACTIVATION_FLAG_INVALID');
 if(live.RUNNER_ALTARE_LIVE!=='true'||live.RUNNER_ALTARE_PAIRING!=='false')throw Error('LIVE_SESSION_FLAGS_REQUIRED');
 const npmVersion=run(__dirname,"npm",["--version"],{capture:true,timeout:15000});
 console.log("[GITPLOG] ENV node="+process.version+" npm="+(/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/.test(npmVersion)?npmVersion:"unknown")+" platform="+process.platform+" arch="+process.arch);
 const disk=fs.statfsSync(__dirname);
 console.log("[GITPLOG] ENV disk_free_mib="+Math.floor(disk.bavail*disk.bsize/1048576)+" memory_total_mib="+Math.floor(os.totalmem()/1048576));
 const manager=permanentRelease(__dirname);
 const initial=manager.initialize();
 prepareInstall({runtimeRevision:initial.revision});
 console.log('[UPDATE] MAIN_SNAPSHOT_OK '+initial.revision);
 const env=Object.fromEntries(['PATH','HOME','USER','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 for(const [k,v] of Object.entries({...vaultConfig,...live}))if(v)env[k]=v;
 // This launcher explicitly opts into the private Storage pilot; a missing or
 // invalid file must never silently switch uploads to a public provider.
 const {loadAltareStorageConfig}=require(path.join(dir,'scripts/altare-storage-config.cjs'));
 const mediaStorage=loadAltareStorageConfig(__dirname);
 Object.assign(env,{RUNNER_MEDIA_LINK_PROVIDER:'supabase'},mediaStorage.env);
 console.log('[STORAGE] ALTARE_PRIVATE_STORAGE_'+mediaStorage.status);
 Object.assign(env,{RUNNER_HOST:'altare',RUNNER_AUTH_STORE:'local',RUNNER_SETTINGS_STORE:'supabase',NODE_ENV:'production',PORT:'27906',RUNNER_ALTARE_PAIRING:live.RUNNER_ALTARE_PAIRING||'false',BOT_AI_MULTIMODAL:'true',BOT_VOICE_TTS:'true',BOT_DEV_ORCHESTRATOR:'false',RUNNER_MEDIA_DIRECT_YTDLP:'true',RUNNER_MEDIA_EXTERNAL_AUDIO_ENABLED:'true',BOT_DEV_POLL_ACCEPTANCE:'false',BOT_DEV_POLL_NATIVE_BASELINE:'false'});
 if(fs.existsSync(path.join(dir,'.env')))throw Error('UNEXPECTED_PROJECT_ENV');
 const {altareBootOptions}=require(path.join(dir,'src/core/altareBootOptions'));
 const opts=altareBootOptions(env,'local-session-nova');
 if(!opts||!opts.id)throw Error('BOOT_CONFIG_INVALID');
 if(live.PAIRING_PHONE_NUMBER&&!/^[1-9][0-9]{7,14}$/.test(live.PAIRING_PHONE_NUMBER))throw Error('PAIRING_NUMBER_INVALID');
 if(Boolean(live.RUNNER_MEDIA_URL)!==Boolean(live.RUNNER_MEDIA_API_KEY))throw Error('MEDIA_CONFIG_INCOMPLETE');
 if(live.RUNNER_MEDIA_URL){
   const u=new URL(live.RUNNER_MEDIA_URL);
   if(u.origin!=='https://runner-media-engine-production.up.railway.app'||u.pathname!=='/'||u.username||u.password||u.search||u.hash)throw Error('MEDIA_URL_INVALID');
 }
 const {settingsMode}=require(path.join(dir,'src/core/settingsStoragePath'));
 const {createSessionVault}=require(path.join(dir,'src/utils/sessionVault'));
 const {readSnapshot,restoreSnapshot}=require(path.join(dir,'src/core/settingsVaultRuntime'));
 const {verifySettings}=require(path.join(dir,'scripts/render-entrypoint'));
 const remote=settingsMode(env);
 const vault=createSessionVault({url:env.SUPABASE_URL,apiKey:env.SUPABASE_SECRET_KEY,key:env.SESSION_VAULT_KEY});
 const tmp=await fsp.mkdtemp(path.join(os.tmpdir(),'altare-launch-'));
 try{const r=await verifySettings({vault,namespace:remote.namespace,storageDir:tmp,readSnapshot,restoreSnapshot});console.log('[LAUNCH] SETTINGS_OK revision '+r.revision);}
 finally{await fsp.rm(tmp,{recursive:true,force:true});}
 console.log('[LAUNCH] IA configurada: '+['GEMINI_API_KEY','GROQ_API_KEY','OPENROUTER_API_KEY','ANTHROPIC_API_KEY','NVIDIA_API_KEY'].filter(k=>Boolean(live[k])).length+' provedor(es)');
 console.log('[LAUNCH] Media Engine configurado: '+Boolean(live.RUNNER_MEDIA_API_KEY));
 console.log('[LAUNCH] Multimidia independente: true');
 console.log('[LAUNCH] PLAY_LOCAL_DISTUBE_ENABLED');
 console.log('[LAUNCH] PLAY_LOCAL_DIAGNOSTICS_ENABLED');
 console.log('[LAUNCH] PLAY_SDK_LIFECYCLE_ENABLED');
 console.log('[LAUNCH] Numero de pareamento configurado: '+Boolean(live.PAIRING_PHONE_NUMBER));
 if(live.RUNNER_ALTARE_LIVE!=='true'){
   console.log('[LAUNCH] ALTARE_CONFIG_OK; WhatsApp DESATIVADO');
   setInterval(()=>{},60000);return;
 }
 const credsPath=path.join(dir,'src/sessions/local-session-nova/creds.json');
 let registered=false;
 try{const st=fs.lstatSync(credsPath);if(!st.isFile()||st.isSymbolicLink()||st.size>1048576)throw Error('LOCAL_AUTH_INVALID');registered=JSON.parse(fs.readFileSync(credsPath,'utf8')).registered===true;}
 catch(e){if(e.code!=='ENOENT')throw Error('LOCAL_AUTH_INVALID');}
 if(!registered&&(!opts.pairingNumber||live.RUNNER_ALTARE_PAIRING!=='true'))throw Error('PAIRING_NOT_AUTHORIZED');
 if(registered)env.RUNNER_ALTARE_PAIRING='false';
 try{localPreflight();}catch{console.warn('[LOCAL] PREFLIGHT_FAILED');}
 // Preserve the configured Gemini key and model alongside the other providers.
 // Local Whisper remains preferred when its model files are verified.
 applyLocalVoicePolicy(env,false);
 const whisper=path.join(__dirname,'runner-local-models','whisper-v1.7.6');
 try{
   const {createHash}=require('node:crypto');
   const model=path.join(whisper,'ggml-tiny.bin'),bin=path.join(whisper,'whisper-cli');
   for(const f of [model,bin]){const st=fs.lstatSync(f);if(!st.isFile()||st.isSymbolicLink()||st.size<1||st.size>128*1024*1024)throw Error('WHISPER_FILE_INVALID');}
   const hash=createHash('sha1');for await(const b of fs.createReadStream(model))hash.update(b);
   if(hash.digest('hex')!=='bd577a113a864445d4c299885e0cb97d4ba92b5f')throw Error('WHISPER_MODEL_HASH');
   fs.accessSync(bin,fs.constants.X_OK);
   applyLocalVoicePolicy(env,true);env.RUNNER_LOCAL_WHISPER_DIR=whisper;
   console.log('[WHISPER] LOCAL_TRANSCRIPTION_ENABLED');
   console.log('[AI] LOCAL_VOICE_REPLY_ENABLED');
 }catch{console.warn('[WHISPER] LOCAL_TRANSCRIPTION_NOT_READY');}
 // When Whisper is ready, only the recognized text enters the text provider chain.
 applyGitplogProfile(env);
 require(path.join(dir,'src/utils/gitplogBootMode')).assertLiveSdkMode(env);
 env.BOT_AI_LOCAL_OCR='false';
 env.BOT_VOICE_TTS='false';
 env.BOT_AI_PROGRESSIVE_TEXT='true';
 console.log('[AI] PROGRESSIVE_COMPLETED_TEXT_ENABLED');
 console.log('[AI] OCCASIONAL_REPLY_PERSONALIZATION_ENABLED');
 console.log('[AI] LOCAL_OCR_DISABLED; no provider changes');
 console.log('[AI] EFFECTIVE_RUNTIME '+JSON.stringify(summarizeAiRuntime(env)));
 console.log('[LAUNCH] Gemini '+(String(env.GEMINI_API_KEY||'').trim()?'configurado':'sem chave configurada')+'; fallback textual preservado.');
 console.log('[LAUNCH] Inicializando sessao local do Runner Bot.');
 assertStopped(oldDir);assertStopped(dir);
 recordActivation(__dirname);
 await supervisePermanent({root:__dirname,env,release,manager,initial});
}

if(require.main===module){
 let release;
 try{release=acquireLock(__dirname);}
 catch{console.error("[GITPLOG] MIGRATION_LOCKED");process.exit(1);}
 main(release).catch(e=>{try{assertStopped(oldDir);assertStopped(dir);release();}catch{console.error("[MANAGER] LOCK_RETAINED_ACTIVE_PROCESS");}const message=String(e.code||e.message||"UNKNOWN");console.error("[GITPLOG] LAUNCH_FAILED "+(/^[A-Z0-9_]{1,80}$/.test(message)?message:"VERIFICATION_FAILED"));process.exitCode=1;});
}
module.exports={DEPENDENCY_FROM,DEPENDENCY_TO,DEPENDENCY_PATHS,dependencyBootstrapPlan,verifyNewDependency,installNewDependency,PERMANENT_BASELINE,PERMANENT_BOOTSTRAP_PATHS,permanentBootstrapPlan,permanentModule,permanentRelease,supervisePermanent,TARGET,applyGitplogProfile,acquireLock,inventory,copyAuth,applyLocalVoicePolicy,summarizeAiRuntime,prepareInstall,recordActivation,assertMigrationContinuity,checkAuthCopy,run,commandStage,failureReason,nativeFailurePackage,installDependencies,recoverCanvas,assertReviewedLifecycles,smokeNativeDependencies,npmErrorCode,npmTransportEnv,npmDiagnosticLines,createNpmInstallPolicy,authInventorySummary,validateAuthInventory,safeAuthBasename,MENU_REVISION,MENU_UPDATE_PATHS,upgradeExistingMenu,AI_REVISION,AI_UPDATE_PATHS,upgradeExistingAi,validateRuntimeChanges,beginDistubeUpdate,verifyDistube,DISTUBE_VERSION,DISTUBE_INTEGRITY};
