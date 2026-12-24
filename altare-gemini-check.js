'use strict';
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {parseEnv}=require('node:util');
const {spawn,spawnSync}=require('node:child_process');
const dir=path.join(__dirname,'runner-candidate-5702786');
const vaultKeys=['SUPABASE_URL','SUPABASE_SECRET_KEY','SESSION_VAULT_KEY','RUNNER_VAULT_SESSION_ID'];
const optionalKeys=['PAIRING_PHONE_NUMBER','GEMINI_API_KEY','GEMINI_MODEL','GROQ_API_KEY','GROQ_MODEL','OPENROUTER_API_KEY','OPENROUTER_MODEL','ANTHROPIC_API_KEY','CLAUDE_MODEL','NVIDIA_API_KEY','NVIDIA_MODEL','RUNNER_MEDIA_URL','RUNNER_MEDIA_API_KEY','KNIGHTBOT_API_KEY','API_URL','RUNNER_ALTARE_LIVE','RUNNER_ALTARE_PAIRING','RUNNER_MEDIA_AUTHORIZED_VIDEO_IDS'];
function readPrivate(name,allowed){
 const file=path.join(__dirname,name);
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||st.size>32768||(st.mode&0o077)!==0)throw Error('PRIVATE_CONFIG_PERMISSIONS');
 const cfg=parseEnv(fs.readFileSync(file,'utf8'));
 if(Object.keys(cfg).some(k=>!allowed.includes(k)))throw Error('PRIVATE_CONFIG_UNKNOWN_KEY');
 return cfg;
}
const oldCommit='f497981686c0a3e97b9d6f10fe0c741162deee51', targetCommit='40d6806fa599e5afb67dd83c38a549961835924e';
const changedPaths=['src/utils/aiProviders.js','src/utils/aiVision.js','src/utils/aiProviderErrorReason.js','tests/ai-provider-error-reason.test.js'];
function updateCommand(cmd,args,capture=false){
 const env=Object.fromEntries(['PATH','HOME','USER','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 Object.assign(env,{CI:'true',GIT_TERMINAL_PROMPT:'0'});
 const r=spawnSync(cmd,args,{cwd:dir,env,encoding:'utf8',stdio:capture?['ignore','pipe','pipe']:'inherit',timeout:180000});
 if(r.error||r.status!==0)throw Error('UPDATE_COMMAND_FAILED');
 return capture?r.stdout.trim():undefined;
}
function verifyRegistered(){
 const st=fs.lstatSync(path.join(dir,'src/sessions/local-session-nova/creds.json'));
 if(!st.isFile()||st.isSymbolicLink()||st.size>1048576||JSON.parse(fs.readFileSync(path.join(dir,'src/sessions/local-session-nova/creds.json'),'utf8')).registered!==true)throw Error('LOCAL_AUTH_INVALID');
}
function updateCandidate(){
 const current=updateCommand('git',['rev-parse','HEAD'],true);
 if(current!==oldCommit&&current!==targetCommit)throw Error('CANDIDATE_MISMATCH');
 if(current===targetCommit)return;
 console.log('[UPDATE] Instalando correcoes de midia; sessao preservada.');
 updateCommand('git',['fetch','--depth=1','https://github.com/runnerbot1122-dev/runner-bot.git',targetCommit]);
 if(updateCommand('git',['rev-parse','FETCH_HEAD'],true)!==targetCommit)throw Error('FETCH_MISMATCH');
 if(updateCommand('git',['diff','--name-only',oldCommit,targetCommit],true).split('\n').sort().join('\n')!==[...changedPaths].sort().join('\n'))throw Error('UNEXPECTED_CHANGED_FILES');
 if(updateCommand('git',['status','--porcelain','--',...changedPaths,'package.json','package-lock.json'],true))throw Error('LOCAL_CHANGES_PRESENT');
 updateCommand('git',['checkout','--detach',targetCommit]);
 try{
   updateCommand(process.execPath,['--check','src/utils/aiProviders.js']);
   updateCommand(process.execPath,['--check','src/utils/aiVision.js']);
   updateCommand(process.execPath,['--test','tests/ai-provider-error-reason.test.js','tests/ai-vision.test.js','tests/ai-audio.test.js','tests/ai-voice-conversation.test.js','tests/ai-voice-tts.test.js','tests/runner-media.test.js','tests/altare-boot-options.test.js']);
 }catch(e){
   updateCommand('git',['checkout','--detach',oldCommit]);
   throw Error('UPDATE_TEST_FAILED_ROLLED_BACK');
 }
 console.log('[UPDATE] ALTARE_GEMINI_DIAGNOSTICS_OK');
}
async function probeGemini(env){
 const key=String(env.GEMINI_API_KEY||'').trim();
 const model=String(env.GEMINI_MODEL||'gemini-3.5-flash-lite').trim();
 if(!key){console.log('[GEMINI_CHECK] KEY_MISSING');return;}
 if(!/^[a-zA-Z0-9._-]{1,100}$/.test(model)){console.log('[GEMINI_CHECK] MODEL_NAME_INVALID');return;}
 try{
   const res=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model),{headers:{'x-goog-api-key':key,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
   const data=await res.json();
   const reason=require(path.join(dir,'src/utils/aiProviderErrorReason')).providerReason({response:{data}});
   const msg=typeof data?.error?.message==='string'?data.error.message:'';
   const category=/location is not supported|unsupported location/i.test(msg)?'LOCATION_RESTRICTED':/age verification|age requirement|must be 18|under 18/i.test(msg)?'AGE_REQUIREMENT':/api key.*(?:expired|invalid|not found)|(?:invalid|expired).*api key/i.test(msg)?'KEY_INVALID_OR_EXPIRED':/billing|prepaid|credit balance/i.test(msg)?'BILLING_OR_CREDITS':reason||'UNSPECIFIED';
   if(res.ok){console.log('[GEMINI_CHECK] HTTP '+res.status+' MODEL_AVAILABLE='+Boolean(data.name==='models/'+model)+' GENERATE_CONTENT='+Boolean(data.supportedGenerationMethods?.includes('generateContent')));}
   else console.log('[GEMINI_CHECK] HTTP '+res.status+' CATEGORY='+category);
 }catch(e){console.log('[GEMINI_CHECK] NETWORK_OR_RESPONSE_ERROR');}
}
async function main(){
 const vaultConfig=readPrivate('.altare-preflight.env',vaultKeys);
 if(vaultKeys.some(k=>!vaultConfig[k]))throw Error('VAULT_CONFIG_MISSING');
 const live=readPrivate('.altare-live.env',optionalKeys);
 if(!['false','true'].includes(live.RUNNER_ALTARE_LIVE||'false')||!['false','true'].includes(live.RUNNER_ALTARE_PAIRING||'false'))throw Error('ACTIVATION_FLAG_INVALID');
 if(live.RUNNER_ALTARE_LIVE!=='true'||live.RUNNER_ALTARE_PAIRING!=='false')throw Error('LIVE_SESSION_FLAGS_REQUIRED');
 verifyRegistered();
 updateCandidate();
 const env=Object.fromEntries(['PATH','HOME','USER','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 for(const [k,v] of Object.entries({...vaultConfig,...live}))if(v)env[k]=v;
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
 console.log('[LAUNCH] Play local yt-dlp: true');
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
 await probeGemini(env);
 console.log('[LAUNCH] Inicializando sessao local do Runner Bot.');
 const child=spawn(process.execPath,['index.js'],{cwd:dir,env,stdio:['ignore','inherit','inherit']});
 for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.on(signal,()=>{child.kill(signal);});
 child.on('error',()=>{console.error('[LAUNCH] CHILD_START_FAILED');process.exit(1);});
 child.on('exit',(code)=>process.exit(code??1));
}
main().catch(e=>{const message=String(e.code||e.message||'UNKNOWN');console.error('[LAUNCH] ALTARE_CONFIG_FAILED: '+(/^[A-Z0-9_]{1,60}$/.test(message)?message:'VERIFICATION_FAILED'));setInterval(()=>{},60000);});
