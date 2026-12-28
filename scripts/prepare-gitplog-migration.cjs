"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const OLD="@whiskeysockets/baileys",VERSION="1.1.1",INTEGRITY="sha512-LgJcyWAKMWGxaxGt7D6pouAbawNWp4N9aYuHrgCQ7ys8vPtbjiKz+/F8cb92UjLVu0PToRTJzv+v4SZa6V3W6Q==";
const EXCLUDED=new Set(["node_modules","sessions","storage",".git","vendor"]);
const IMPORT= /((?:\brequire(?:\.resolve)?|\bimport)\s*\(\s*['"]|\b(?:from|import)\s+['"])@whiskeysockets\/baileys(?=['"]|\/)/g;
function rewriteSource(s){return s.replace(IMPORT,(_,prefix)=>prefix+"gitplog");}
function manifestFor(m){
 assert.ok(m.dependencies?.[OLD],"OFFICIAL_BASELINE_REQUIRED");
 const result=structuredClone(m);
 for(const field of ["dependencies","devDependencies","optionalDependencies","peerDependencies"]){
  if(result[field])delete result[field][OLD];
 }
 result.dependencies.gitplog=VERSION;
 result.dependencies=Object.fromEntries(Object.entries(result.dependencies).sort(([a],[b])=>a.localeCompare(b)));
 return result;
}
function read(p){return JSON.parse(fs.readFileSync(p,"utf8"));}
function write(p,v){fs.writeFileSync(p,JSON.stringify(v,null,2)+"\n");}
function stageRoot(dir){
 const root=fs.realpathSync(dir);
 if(fs.existsSync(path.join(root,".git"))||fs.existsSync(path.join(root,"node_modules"))||!fs.existsSync(path.join(root,".gitplog-migration-stage")))throw Error("DISPOSABLE_STAGE_REQUIRED");
 for(const rel of ["src/sessions","sessions"]){
  const p=path.join(root,rel);
  if(fs.existsSync(p)&&fs.readdirSync(p).length)throw Error("SESSION_DIRECTORY_NOT_EMPTY");
 }
 return root;
}
function files(root,dir){
 const p=path.join(root,dir);
 if(!fs.existsSync(p))return [];
 return fs.readdirSync(p,{withFileTypes:true}).flatMap(e=>{
  if(e.isSymbolicLink())throw Error("SOURCE_SYMLINK");
  if(e.isDirectory())return EXCLUDED.has(e.name)?[]:files(root,path.join(dir,e.name));
  return e.isFile()&&/\.(?:js|mjs|cjs)$/.test(e.name)?[path.join(dir,e.name)]:[];
 });
}
const RUNTIME=[
 '"use strict";',
 'function runtimeProfile({sessionId,env=process.env}){',
 ' if((env.RUNNER_SDK||"gitplog")!=="gitplog")throw Error("RUNNER_SDK_INVALID");',
 ' if(env.RUNNER_AUTH_STORE!=="local"||env.RUNNER_VAULT_SESSION_ID||env.BOT_DEV_POLL_ACCEPTANCE==="true"||env.BOT_DEV_POLL_NATIVE_BASELINE==="true")throw Error("GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED");',
 ' if(sessionId!=="gitplog-candidate"||env.RUNNER_GITPLOG_PILOT_SESSION!==sessionId)throw Error("GITPLOG_SESSION_MISMATCH");',
 ' return Object.freeze({provider:"gitplog",authPath:"src/sessions/gitplog-candidate",offlineOnly:true});',
 '}',
 'function validateRuntime({factory,sessionId,env=process.env,verify=fn=>require("./gitplogTablePilot").exactGitplogFactory(fn)}){const profile=runtimeProfile({sessionId,env});if(!verify(factory))throw Error("GITPLOG_IDENTITY_UNVERIFIED");return profile;}',
 'function assertMayConnect(){throw Error("GITPLOG_OFFLINE_MIGRATION_ONLY");}',
 'module.exports={runtimeProfile,validateRuntime,assertMayConnect};',''
].join("\n");
const LOADER=[
 '"use strict";',
 'const {runtimeProfile,validateRuntime,assertMayConnect}=require("./gitplogRuntime");',
 'function createSdkLoader({candidate=()=>require("gitplog"),verify}={}){',
 ' function load({sessionId,env=process.env,purpose="live"}){',
 '  if(purpose!=="live"&&purpose!=="offline")throw Error("RUNNER_SDK_PURPOSE_INVALID");',
 '  if(purpose==="live")assertMayConnect();',
 '  runtimeProfile({sessionId,env});const sdk=candidate(),factory=sdk?.default||sdk?.makeWASocket;',
 '  const runtime=validateRuntime({factory,sessionId,env,verify});',
 '  for(const name of ["useMultiFileAuthState","fetchLatestWaWebVersion","downloadMediaMessage","normalizeMessageContent"])if(typeof sdk?.[name]!=="function")throw Error("RUNNER_SDK_API_MISSING");',
 '  if(!sdk.DisconnectReason||typeof sdk.DisconnectReason.loggedOut!=="number")throw Error("RUNNER_SDK_API_MISSING");',
 '  return Object.freeze({runtime,sdk,factory});',
 ' }return Object.freeze({load});',
 '}',
 'module.exports={createSdkLoader,loader:createSdkLoader()};',''
].join("\n");
const BOOT='"use strict";\nfunction assertLiveSdkMode(env=process.env){if((env.RUNNER_SDK||"gitplog")!=="gitplog")throw Error("RUNNER_SDK_INVALID");throw Error("GITPLOG_OFFLINE_MIGRATION_ONLY");}\nmodule.exports={assertLiveSdkMode};\n';
function stage(dir){
 const root=stageRoot(dir),manifestPath=path.join(root,"package.json");
 const manifest=manifestFor(read(manifestPath));
 const source=[...["src","figurinha-com-som","packages","tests"].flatMap(p=>files(root,p)),...["index.js","pairing-server.js"].filter(p=>fs.existsSync(path.join(root,p)))];
 const changed=new Set();
 for(const rel of source){
  const p=path.join(root,rel),before=fs.readFileSync(p,"utf8"),after=rewriteSource(before);
  if(before!==after){fs.writeFileSync(p,after);changed.add(rel);}
 }
 for(const [rel,code] of Object.entries({"src/utils/gitplogRuntime.js":RUNTIME,"src/utils/gitplogSdkProfile.js":LOADER,"src/utils/gitplogBootMode.js":BOOT})){
  if(!fs.existsSync(path.join(root,rel)))throw Error("MISSING_RUNTIME_SOURCE");
  fs.writeFileSync(path.join(root,rel),code);changed.add(rel);
 }
 // The migrated kit must not search for or patch any other SDK.
 const soundPath=path.join(root,"figurinha-com-som/lib/soundSticker.mjs");
 const sound=fs.readFileSync(soundPath,"utf8");
 const nativeSound=sound.replace(/const BAILEYS_NAMES = \[[^\n]+\];/,"const BAILEYS_NAMES = ['gitplog'];");
 if(!nativeSound.includes("const BAILEYS_NAMES = ['gitplog'];")||!nativeSound.includes("nativeGitplog()"))throw Error("SOUND_STICKER_NATIVE_MIGRATION_REQUIRED");
 fs.writeFileSync(soundPath,nativeSound);changed.add("figurinha-com-som/lib/soundSticker.mjs");
 const bridgePath=path.join(root,"src/utils/soundStickerKit.js");
 const bridge=fs.readFileSync(bridgePath,"utf8").replace("kit.useBaileys(baileys)","kit.useBaileys(baileys, \"gitplog\")");
 if(!bridge.includes('kit.useBaileys(baileys, "gitplog")'))throw Error("SOUND_STICKER_SDK_BIND_REQUIRED");
 fs.writeFileSync(bridgePath,bridge);changed.add("src/utils/soundStickerKit.js");
 write(manifestPath,manifest);
 // Historical identity checks and diagnostic references are NOT rewritten.
 // Remaining dynamic specifiers are surfaced for review, not silently ignored.
 const legacyReferences=source.filter(rel=>fs.readFileSync(path.join(root,rel),"utf8").includes(OLD));
 const report={provider:"gitplog",version:VERSION,modifiedSources:[...changed].sort(),legacyReferences,liveBoot:"blocked"};
 write(path.join(root,"gitplog-migration-inventory.json"),report);
 return report;
}
function assertSingleLock(lock){
 const p=lock.packages;
 if(lock.lockfileVersion!==3||!p||p[""]?.dependencies?.gitplog!==VERSION||p[""]?.dependencies?.[OLD])throw Error("GITPLOG_LOCK_ROOT_INVALID");
 const entries=Object.entries(p);
 const candidates=entries.filter(([k,v])=>/(?:^|\/)node_modules\/gitplog$/.test(k)||v.name==="gitplog");
 if(candidates.length!==1||candidates[0][0]!=="node_modules/gitplog"||candidates[0][1].version!==VERSION||candidates[0][1].integrity!==INTEGRITY||candidates[0][1].resolved!=="https://registry.npmjs.org/gitplog/-/gitplog-1.1.1.tgz")throw Error("GITPLOG_LOCK_IDENTITY_INVALID");
 if(entries.some(([k,v])=>/(?:^|\/)node_modules\/(?:@whiskeysockets\/baileys|baileys|plogme)$/.test(k)||[OLD,"baileys","plogme"].includes(v.name)))throw Error("SECOND_WHATSAPP_SDK_PRESENT");
 return {provider:"gitplog",version:VERSION,integrityVerified:true,secondarySdkCount:0};
}
if(require.main===module){
 const [action,dir]=process.argv.slice(2);
 if(action==="stage")console.log(JSON.stringify(stage(dir)));
 else if(action==="check-lock")console.log(JSON.stringify(assertSingleLock(read(path.join(dir,"package-lock.json")))));
 else throw Error("INVALID_MIGRATION_ACTION");
}
module.exports={manifestFor,rewriteSource,stage,assertSingleLock,VERSION,INTEGRITY};
