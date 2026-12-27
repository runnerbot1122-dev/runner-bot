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
// This release is explicitly pinned to a validated main snapshot.
const targetCommit='ef3cdd2b0e21d76ba08ef45a92322ff2aa0a9fcc';
const playPaths=['src/commands/member/play.js','src/commands/member/play_opcao.js','src/utils/runnerMediaFlow.js','src/utils/youtubeAudio.js'];
const launcherPaths=['scripts/altare-local-transcription-launch.js','scripts/altare-whisper-preflight-launch.js'];
const audioPaths=['src/utils/aiLocalWhisper.js','src/utils/aiVoiceConversation.js','tests/ai-local-whisper.test.js'];
const expectedChanges=Object.freeze({
  "83f4f71bd6b1dbc108e093ae4b6d4b5876c7ba0d": [
    "docs/ai-agent-provider-independent.md",
    "docs/altare-multimodal-release.md",
    "scripts/altare-multimodal-launch.js",
    "src/commands/ia/modoia.js",
    "src/utils/aiCommandRegistry.js",
    "src/utils/aiConversation.js",
    "src/utils/aiFunctionCalling.js",
    "src/utils/aiLocalVoiceReply.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiPortableAgent.js",
    "src/utils/aiRichResponse.js",
    "src/utils/aiTaskLedger.js",
    "tests/ai-command-registry.test.js",
    "tests/ai-mode-provider-selection.test.js",
    "tests/ai-portable-agent.test.js",
    "tests/ai-task-ledger.test.js",
    "tests/altare-multimodal-launch.test.js"
  ],
  "7ada1eb441e40b4e8caf45c4ee7026cc54a29a4d": [
    ".github/workflows/altare-multimodal-release.yml",
    "docs/ai-agent-provider-independent.md",
    "docs/altare-multimodal-release.md",
    "scripts/altare-multimodal-launch.js",
    "src/commands/ia/modoia.js",
    "src/utils/aiCommandRegistry.js",
    "src/utils/aiConversation.js",
    "src/utils/aiFunctionCalling.js",
    "src/utils/aiLocalVoiceReply.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiPortableAgent.js",
    "src/utils/aiRichResponse.js",
    "src/utils/aiTaskLedger.js",
    "src/utils/aiVoiceConversation.js",
    "tests/ai-command-registry.test.js",
    "tests/ai-mode-provider-selection.test.js",
    "tests/ai-portable-agent.test.js",
    "tests/ai-task-ledger.test.js",
    "tests/ai-voice-conversation.test.js",
    "tests/altare-multimodal-launch.test.js"
  ],
  "258c7a4869bd94b116c6285b50690b8a17c8863a": [
    ".github/workflows/ai-local-ocr.yml",
    ".github/workflows/altare-multimodal-release.yml",
    "docs/ai-agent-provider-independent.md",
    "docs/ai-reply-personalization.md",
    "docs/altare-multimodal-release.md",
    "docs/gitplog-integration-status.md",
    "docs/multimodal-cody-reference.md",
    "docs/multimodal-original-references.md",
    "docs/multimodal-video-timeline.md",
    "index.js",
    "packages/runner-baileys/gitplog-table.js",
    "packages/runner-baileys/offline-rich-builder.js",
    "packages/runner-baileys/test/gitplog-table.test.js",
    "packages/runner-baileys/test/offline-rich-builder.test.js",
    "pairing-server.js",
    "scripts/altare-local-transcription-launch.js",
    "scripts/altare-multimodal-launch.js",
    "src/commands/ia/modoia.js",
    "src/commands/member/enquete.js",
    "src/commands/owner/richteste.js",
    "src/core/connection.js",
    "src/utils/aiAddressedMedia.js",
    "src/utils/aiAudio.js",
    "src/utils/aiCommandRegistry.js",
    "src/utils/aiConsoleRouter.js",
    "src/utils/aiConversation.js",
    "src/utils/aiDocument.js",
    "src/utils/aiFunctionCalling.js",
    "src/utils/aiLocalOcr.js",
    "src/utils/aiLocalVoiceReply.js",
    "src/utils/aiMessageCapabilities.js",
    "src/utils/aiMultimodalContext.js",
    "src/utils/aiMultimodalIntent.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiPollSdkVersion.js",
    "src/utils/aiPortableAgent.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiProviders.js",
    "src/utils/aiReplyPersonalization.js",
    "src/utils/aiRichMessages.js",
    "src/utils/aiRichResponse.js",
    "src/utils/aiTaskLedger.js",
    "src/utils/aiTextReplyDelivery.js",
    "src/utils/aiVideo.js",
    "src/utils/aiVision.js",
    "src/utils/aiVoiceConversation.js",
    "src/utils/gitplogBootMode.js",
    "src/utils/gitplogCapabilities.js",
    "src/utils/gitplogPollAssets.js",
    "src/utils/gitplogPollCommand.js",
    "src/utils/gitplogPollImages.js",
    "src/utils/gitplogPollInput.js",
    "src/utils/gitplogPollRemoteAssets.js",
    "src/utils/gitplogPollRouting.js",
    "src/utils/gitplogPollVerifier.js",
    "src/utils/gitplogPublicPoll.js",
    "src/utils/gitplogRuntime.js",
    "src/utils/gitplogSdkProfile.js",
    "src/utils/gitplogTablePilot.js",
    "tests/ai-addressed-media.test.js",
    "tests/ai-command-registry.test.js",
    "tests/ai-document.test.js",
    "tests/ai-local-ocr.test.js",
    "tests/ai-message-capabilities.test.js",
    "tests/ai-mode-provider-selection.test.js",
    "tests/ai-multimodal-context.test.js",
    "tests/ai-multimodal-intent.test.js",
    "tests/ai-portable-agent.test.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-reply-personalization.test.js",
    "tests/ai-task-ledger.test.js",
    "tests/ai-text-reply-delivery.test.js",
    "tests/ai-video.test.js",
    "tests/ai-vision.test.js",
    "tests/ai-voice-conversation.test.js",
    "tests/altare-multimodal-launch.test.js",
    "tests/gitplog-capability-restrictions.test.js",
    "tests/gitplog-poll-command.test.js",
    "tests/gitplog-poll-images.test.js",
    "tests/gitplog-poll-remote-assets.test.js",
    "tests/gitplog-poll-routing.test.js",
    "tests/gitplog-poll-verifier.test.js",
    "tests/gitplog-public-poll.test.js",
    "tests/gitplog-runtime.test.js",
    "tests/gitplog-table-pilot.test.js"
  ],
  "71f97c8b3223da25254ddc929f9f0900a0a7bcf3": [
    "docs/ai-agent-provider-independent.md",
    "src/commands/ia/modoia.js",
    "src/utils/aiCommandRegistry.js",
    "src/utils/aiConversation.js",
    "src/utils/aiFunctionCalling.js",
    "src/utils/aiLocalVoiceReply.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiPortableAgent.js",
    "src/utils/aiRichResponse.js",
    "src/utils/aiTaskLedger.js",
    "tests/ai-command-registry.test.js",
    "tests/ai-mode-provider-selection.test.js",
    "tests/ai-portable-agent.test.js",
    "tests/ai-task-ledger.test.js"
  ],
  "b31940f6e9e7e45d38bc57696106f359e41e37b0": [
    "docs/ai-agent-provider-independent.md",
    "src/commands/ia/modoia.js",
    "src/utils/aiConversation.js",
    "src/utils/aiFunctionCalling.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiPortableAgent.js",
    "src/utils/aiTaskLedger.js",
    "tests/ai-mode-provider-selection.test.js",
    "tests/ai-task-ledger.test.js"
  ]
});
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
function updateCandidate(run=updateCommand){
 const current=run('git',['rev-parse','HEAD'],true);
 if(current===targetCommit){
   if(run('git',['status','--porcelain','--',...new Set(Object.values(expectedChanges).flat()),'package.json','package-lock.json'],true))throw Error('LOCAL_CHANGES_PRESENT');
   console.log('[UPDATE] ALTARE_LOCAL_TRANSCRIPTION_UPDATE_OK');console.log('[UPDATE] MAIN_SNAPSHOT_OK '+targetCommit);return;
 }
 const changedPaths=expectedChanges[current];
 if(!changedPaths)throw Error('CANDIDATE_MISMATCH');
 console.log('[UPDATE] Instalando snapshot da main; sessao preservada.');
 run('git',['fetch','--depth=1','https://github.com/runnerbot1122-dev/runner-bot.git',targetCommit]);
 if(run('git',['rev-parse','FETCH_HEAD'],true)!==targetCommit)throw Error('FETCH_MISMATCH');
 if(run('git',['diff','--name-only',current,targetCommit],true).split('\n').sort().join('\n')!==[...changedPaths].sort().join('\n'))throw Error('UNEXPECTED_CHANGED_FILES');
 if(run('git',['status','--porcelain','--',...changedPaths,'package.json','package-lock.json'],true))throw Error('LOCAL_CHANGES_PRESENT');
 run('git',['checkout','--detach',targetCommit]);
 try{
   run(process.execPath,['--check','src/utils/aiLocalWhisper.js']);
   run(process.execPath,['--check','src/utils/aiVoiceConversation.js']);
   for(const p of [...playPaths,'src/utils/localGraphics.js','src/commands/member/grafico.js','src/commands/member/paleta.js','src/utils/progressiveTextPilot.js','src/utils/responseChannelContext.js','src/utils/aiProgressiveDelivery.js','src/utils/aiNaturalConversation.js','src/utils/aiRichNativePilot.js','src/utils/aiRichEngineV2.js','src/utils/aiRichShape.js','src/commands/owner/richteste.js','src/commands/owner/streamteste.js'])run(process.execPath,['--check',p]);
   for(const p of ['src/commands/member/gerarlink.js','src/utils/publicMediaLink.js','src/utils/aiRichObserver.js'])run(process.execPath,['--check',p]);
   run(process.execPath,['--test','tests/public-media-link.test.js','tests/ai-rich-observer.test.js']);
   for(const p of ['scripts/altare-storage-config.cjs','scripts/gerarlink-storage-probe.cjs','src/utils/signedMediaRuntime.js','src/utils/signedMediaStorage.js'])run(process.execPath,['--check',p]);
   run(process.execPath,['--test','tests/signed-media-storage.test.js','tests/signed-media-runtime.test.js','tests/signed-media-command.test.js','tests/gerarlink-storage-probe.test.js']);
   for(const p of changedPaths.filter(p=>/\.(?:js|cjs|mjs)$/.test(p)))run(process.execPath,['--check',p]);
   run(process.execPath,['--test','--test-concurrency=1','tests/ai-addressed-media.test.js','tests/ai-document.test.js','tests/ai-local-ocr.test.js','tests/ai-multimodal-context.test.js','tests/ai-multimodal-intent.test.js','tests/ai-reply-personalization.test.js','tests/ai-text-reply-delivery.test.js','tests/ai-video.test.js','tests/gitplog-runtime.test.js','tests/gitplog-capability-restrictions.test.js','tests/gitplog-poll-command.test.js','tests/gitplog-table-pilot.test.js']);
   run(process.execPath,['--test','--test-concurrency=1','tests/ai-portable-agent.test.js','tests/ai-task-ledger.test.js','tests/ai-mode-provider-selection.test.js','tests/ai-command-registry.test.js','tests/ai-function-calling.test.js','tests/ai-agent-orchestrator.test.js']);
   run(process.execPath,['--test','tests/ai-rich-classic3.test.js','tests/ai-rich-shape.test.js','tests/ai-rich-engine-v2.test.js','tests/ai-rich-native-pilot.test.js','tests/ai-progressive-delivery.test.js','tests/progressive-text-pilot.test.js','tests/local-graphics.test.js','tests/ai-local-whisper.test.js','tests/ai-vision.test.js','tests/ai-audio.test.js','tests/ai-voice-conversation.test.js','tests/ai-voice-tts.test.js','tests/runner-media.test.js','tests/altare-boot-options.test.js']);
 }catch(e){
   run('git',['checkout','--detach',current]);
   throw Error('UPDATE_TEST_FAILED_ROLLED_BACK');
 }
 console.log('[UPDATE] ALTARE_LOCAL_TRANSCRIPTION_UPDATE_OK');
 console.log('[UPDATE] MAIN_SNAPSHOT_OK '+targetCommit);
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
 env.RUNNER_SDK='baileys';
 env.BOT_AI_LOCAL_OCR='false';
 env.BOT_VOICE_TTS='false';
 env.BOT_AI_PROGRESSIVE_TEXT='true';
 console.log('[AI] PROGRESSIVE_COMPLETED_TEXT_ENABLED');
 console.log('[AI] OCCASIONAL_REPLY_PERSONALIZATION_ENABLED');
 console.log('[AI] LOCAL_OCR_DISABLED; no provider changes');
 console.log('[AI] EFFECTIVE_RUNTIME '+JSON.stringify(summarizeAiRuntime(env)));
 console.log('[LAUNCH] Gemini '+(String(env.GEMINI_API_KEY||'').trim()?'configurado':'sem chave configurada')+'; fallback textual preservado.');
 console.log('[LAUNCH] Inicializando sessao local do Runner Bot.');
 const child=spawn(process.execPath,['index.js'],{cwd:dir,env,stdio:['ignore','inherit','inherit']});
 for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.on(signal,()=>{child.kill(signal);});
 child.on('error',()=>{console.error('[LAUNCH] CHILD_START_FAILED');process.exit(1);});
 child.on('exit',(code)=>process.exit(code??1));
}
if(require.main===module)main().catch(e=>{const message=String(e.code||e.message||'UNKNOWN');console.error('[LAUNCH] ALTARE_CONFIG_FAILED: '+(/^[A-Z0-9_]{1,60}$/.test(message)?message:'VERIFICATION_FAILED'));setInterval(()=>{},60000);});

module.exports={targetCommit,expectedChanges,updateCandidate,applyLocalVoicePolicy,summarizeAiRuntime};
