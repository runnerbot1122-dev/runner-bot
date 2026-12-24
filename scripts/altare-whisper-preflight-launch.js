'use strict';
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {parseEnv}=require('node:util');
const {spawn,spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {Readable,Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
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
const oldCommit='7d005c25c57ce2b041edd782103406bca42d228b', targetCommit='d848e200bb7d0798cce84e02070675c180e6005b';
const changedPaths=['scripts/altare-local-preflight-launch.js'];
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
 if(updateCommand('git',['diff','--name-only',oldCommit,targetCommit],true)!==[...changedPaths].sort().join('\n'))throw Error('UNEXPECTED_CHANGED_FILES');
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
 console.log('[UPDATE] ALTARE_MAIN_BASELINE_OK');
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
const modelRoot=path.join(__dirname,'runner-local-models');
const whisperDir=path.join(modelRoot,'whisper-v1.7.6');
const sourceCommit='a8d002cfd879315632a579e73f0148d06959de36';
const safeEnv={PATH:process.env.PATH||'/usr/bin:/bin',HOME:__dirname,LANG:'C',GIT_TERMINAL_PROMPT:'0',OMP_NUM_THREADS:'1',CMAKE_BUILD_PARALLEL_LEVEL:'1'};
function localRun(cmd,args,cwd,timeout=120000){
 return new Promise((resolve,reject)=>{
  const child=spawn(cmd,args,{cwd,env:safeEnv,stdio:['ignore','inherit','inherit'],detached:true});
  const timer=setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL');}catch{};reject(Error('LOCAL_PROCESS_TIMEOUT'));},timeout);
  child.once('error',()=>{clearTimeout(timer);reject(Error('LOCAL_PROCESS_START_FAILED'));});
  child.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error('LOCAL_PROCESS_FAILED'));});
 });
}
async function verifiedDownload(url,dest,algorithm,digest,maxBytes){
 let response=await fetch(url,{redirect:'follow',signal:AbortSignal.timeout(180000)});
 if(!response.ok||!response.body||!response.url.startsWith('https://'))throw Error('LOCAL_DOWNLOAD_HTTP');
 const hash=createHash(algorithm);let total=0;
 await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,enc,cb){total+=chunk.length;if(total>maxBytes)return cb(Error('LOCAL_DOWNLOAD_LIMIT'));hash.update(chunk);cb(null,chunk);}}),fs.createWriteStream(dest,{flags:'wx',mode:0o600}));
 if(hash.digest('hex')!==digest)throw Error('LOCAL_DOWNLOAD_HASH');
}
async function whisperPreflight(){
 if(process.arch!=='x64'||process.platform!=='linux')throw Error('LOCAL_ARCH_UNSUPPORTED');
 fs.mkdirSync(modelRoot,{recursive:true,mode:0o700});
 if(fs.lstatSync(modelRoot).isSymbolicLink())throw Error('LOCAL_ROOT_INVALID');
 const marker=path.join(whisperDir,'ready.json');
 if(fs.existsSync(marker)&&fs.existsSync(path.join(whisperDir,'whisper-cli'))&&fs.existsSync(path.join(whisperDir,'ggml-tiny.bin'))){console.log('[WHISPER] EXISTING_PREFLIGHT_OK');return;}
 const attempt=path.join(modelRoot,'.whisper-v1.7.6-attempted');
 if(fs.existsSync(attempt)){console.log('[WHISPER] PREVIOUS_ATTEMPT_EXISTS; skipping automatic reinstall');return;}
 fs.writeFileSync(attempt,'attempted\n',{flag:'wx',mode:0o600});
 const stage=await fsp.mkdtemp(path.join(modelRoot,'.whisper-stage-'));
 try{
  console.log('[WHISPER] Downloading pinned official CMake package');
  const cmakeArchive=path.join(stage,'cmake.tar.gz');
  await verifiedDownload('https://github.com/Kitware/CMake/releases/download/v3.31.10/cmake-3.31.10-linux-x86_64.tar.gz',cmakeArchive,'sha256','3cb3dd247b6a1de2d0f4b20c6fd4326c9024e894cebc9dc8699758887e566ca7',60*1024*1024);
  const cmakeRoot=path.join(stage,'cmake');fs.mkdirSync(cmakeRoot,{mode:0o700});
  await localRun('tar',['-xzf',cmakeArchive,'--strip-components=1','-C',cmakeRoot],stage);
  fs.unlinkSync(cmakeArchive);
  const cmake=path.join(cmakeRoot,'bin/cmake');
  await localRun(cmake,['--version'],stage);
  console.log('[WHISPER] Fetching pinned upstream source');
  const source=path.join(stage,'source');fs.mkdirSync(source,{mode:0o700});
  await localRun('git',['init','-q'],source);
  await localRun('git',['fetch','--depth=1','https://github.com/ggml-org/whisper.cpp.git',sourceCommit],source);
  await localRun('git',['checkout','--detach','FETCH_HEAD'],source);
  const checked=spawnSync('git',['rev-parse','HEAD'],{cwd:source,env:safeEnv,encoding:'utf8'});
  if(checked.status!==0||checked.stdout.trim()!==sourceCommit)throw Error('LOCAL_SOURCE_MISMATCH');
  console.log('[WHISPER] Building CPU-only, one job');
  const build=path.join(stage,'build');
  await localRun(cmake,['-S',source,'-B',build,'-DCMAKE_BUILD_TYPE=Release','-DBUILD_SHARED_LIBS=OFF','-DWHISPER_BUILD_TESTS=OFF','-DWHISPER_BUILD_SERVER=OFF','-DWHISPER_BUILD_EXAMPLES=ON','-DGGML_NATIVE=ON','-DGGML_OPENMP=OFF','-DGGML_CUDA=OFF'],stage);
  await localRun(cmake,['--build',build,'--target','whisper-cli','--parallel','1'],stage,600000);
  const bin=path.join(build,'bin/whisper-cli');
  await localRun(bin,['--help'],stage);
  console.log('[WHISPER] Downloading multilingual tiny model');
  const model=path.join(stage,'ggml-tiny.bin');
  await verifiedDownload('https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',model,'sha1','bd577a113a864445d4c299885e0cb97d4ba92b5f',80*1024*1024);
  const wav=path.join(stage,'sample.wav'),out=path.join(stage,'sample-result');
  await localRun('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-i',path.join(source,'samples/jfk.wav'),'-ac','1','-ar','16000','-c:a','pcm_s16le',wav],stage);
  console.log('[WHISPER] Running public upstream speech fixture');
  const start=Date.now();
  await localRun(bin,['-m',model,'-f',wav,'-l','en','-t','1','-nt','-otxt','-of',out],stage,120000);
  const transcript=fs.readFileSync(out+'.txt','utf8');
  if(!/country/i.test(transcript)||!/ask/i.test(transcript))throw Error('LOCAL_FIXTURE_TRANSCRIPT_MISMATCH');
  if(fs.existsSync(whisperDir))throw Error('LOCAL_DEST_EXISTS');
  const ready=path.join(stage,'ready');fs.mkdirSync(ready,{mode:0o700});
  fs.copyFileSync(bin,path.join(ready,'whisper-cli'));fs.chmodSync(path.join(ready,'whisper-cli'),0o700);
  fs.renameSync(model,path.join(ready,'ggml-tiny.bin'));
  fs.writeFileSync(path.join(ready,'ready.json'),JSON.stringify({sourceCommit,model:'tiny',sampleMs:Date.now()-start}),{mode:0o600});
  fs.renameSync(ready,whisperDir);
  console.log('[WHISPER] sample_ms='+(Date.now()-start));
  console.log('[WHISPER] ALTARE_WHISPER_PREFLIGHT_OK');
 }finally{await fsp.rm(stage,{recursive:true,force:true});}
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
 try{localPreflight();}catch{console.warn('[LOCAL] PREFLIGHT_FAILED');}
 try{await whisperPreflight();}catch(e){const code=String(e?.message||'UNKNOWN');console.warn('[WHISPER] ALTARE_WHISPER_PREFLIGHT_FAILED '+(/^[A-Z0-9_]{1,60}$/.test(code)?code:'LOCAL_SETUP_FAILED'));}
 // Leave the stored key untouched; do not send requests to an ineligible provider.
 delete env.GEMINI_API_KEY;
 console.log('[LAUNCH] Gemini temporariamente desativado; runtime local ainda nao instalado.');
 console.log('[LAUNCH] Inicializando sessao local do Runner Bot.');
 const child=spawn(process.execPath,['index.js'],{cwd:dir,env,stdio:['ignore','inherit','inherit']});
 for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.on(signal,()=>{child.kill(signal);});
 child.on('error',()=>{console.error('[LAUNCH] CHILD_START_FAILED');process.exit(1);});
 child.on('exit',(code)=>process.exit(code??1));
}
main().catch(e=>{const message=String(e.code||e.message||'UNKNOWN');console.error('[LAUNCH] ALTARE_CONFIG_FAILED: '+(/^[A-Z0-9_]{1,60}$/.test(message)?message:'VERIFICATION_FAILED'));setInterval(()=>{},60000);});
