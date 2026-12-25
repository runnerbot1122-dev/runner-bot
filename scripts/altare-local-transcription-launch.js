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
const targetCommit='575cb3c62d60a24a659d23f883ec62e231fb82cf';
const playPaths=['src/commands/member/play.js','src/commands/member/play_opcao.js','src/utils/runnerMediaFlow.js','src/utils/youtubeAudio.js'];
const launcherPaths=['scripts/altare-local-transcription-launch.js','scripts/altare-whisper-preflight-launch.js'];
const audioPaths=['src/utils/aiLocalWhisper.js','src/utils/aiVoiceConversation.js','tests/ai-local-whisper.test.js'];
const expectedChanges={
  "d848e200bb7d0798cce84e02070675c180e6005b": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/local-graphics.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "scripts/altare-whisper-preflight-launch.js",
    "src/commands/member/grafico.js",
    "src/commands/member/paleta.js",
    "src/commands/member/play.js",
    "src/commands/member/play_opcao.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiLocalWhisper.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/aiVoiceConversation.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "src/utils/runnerMediaFlow.js",
    "src/utils/youtubeAudio.js",
    "tests/ai-local-whisper.test.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "caf7e54e250bd284f8a25c9e0bd20f309f8a7997": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/local-graphics.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "scripts/altare-whisper-preflight-launch.js",
    "src/commands/member/grafico.js",
    "src/commands/member/paleta.js",
    "src/commands/member/play.js",
    "src/commands/member/play_opcao.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "src/utils/runnerMediaFlow.js",
    "src/utils/youtubeAudio.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "94b5494632d5147a1a316d9d731adb080c88827f": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/local-graphics.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/member/grafico.js",
    "src/commands/member/paleta.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "src/utils/youtubeAudio.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "42bb7a95de1ebeaf1924e298ca4d17f40117d917": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/local-graphics.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/member/grafico.js",
    "src/commands/member/paleta.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "src/utils/youtubeAudio.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "6447b3a8b4c948f36e9bdb5e9023e6371844e781": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/local-graphics.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/member/grafico.js",
    "src/commands/member/paleta.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "src/utils/youtubeAudio.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "6790d1d5f48113e635990bf5b5a3c4374d039eb9": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/local-graphics.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/member/grafico.js",
    "src/commands/member/paleta.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "8b1f93018bfbf41c41022071f3dbdd327d331cea": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/local-graphics.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/member/grafico.js",
    "src/commands/member/paleta.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "ec4b411d039bbc7fe4e0025ee613edd3f39b6360": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "6be113690c7056190b063c8b6c6add5b8210b2d6": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/progressive-text-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/commands/owner/streamteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "dd3366ea6d8f5472c8ce77efaa602e41627f5130": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "10d76df8b366e68060f3faaed481b8e59e108738": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "src/utils/localGraphics.js",
    "src/utils/progressiveTextPilot.js",
    "src/utils/responseChannelContext.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js",
    "tests/local-graphics.test.js",
    "tests/progressive-text-pilot.test.js"
  ],
  "5e3a30703285c1cddef886526a72709f851fac5b": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "3976a09a94a4652c98c953048353748d8313991a": [
    "docs/ai-progressive-delivery.md",
    "docs/ai-rich-native-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiNaturalConversation.js",
    "src/utils/aiProgressiveDelivery.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "tests/ai-progressive-delivery.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "eef69e93f241c0f895d3dc094bdc7005902f7a0d": [
    "docs/ai-rich-native-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "637252796893a5aee7d479eb2600db4310bbf51c": [
    "docs/ai-rich-native-pilot.md",
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "d5d27b068968e42a1532f03f154557816760f3a6": [
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "c57b898d77b4a1e07aec02936624444e3100ae2e": [
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "b378b4c9f445ffbe06630deb0e14da9567e64277": [
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "452d219c9435b314b48087cc5d7793faa5131321": [
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "8023f08768979d76f29269341bf4d8546f1adf01": [
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "28fa4e53fe07a6025bec90ccf70f4479bc830e3b": [
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-shape.test.js"
  ],
  "0f02fb2e8ec47136f637735b984784c17302adee": [
    "docs/runner-rich-engine-v2.md",
    "scripts/altare-local-transcription-launch.js",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js"
  ],
  "454436323f570a350800ba05278a499f770897e4": [
    "docs/runner-rich-engine-v2.md",
    "src/commands/owner/richteste.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichShape.js",
    "tests/ai-rich-classic3.test.js"
  ]
};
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
 if(current===targetCommit){console.log('[UPDATE] ALTARE_LOCAL_TRANSCRIPTION_UPDATE_OK');console.log('[UPDATE] MAIN_SNAPSHOT_OK '+targetCommit);return;}
 const changedPaths=expectedChanges[current];
 if(!changedPaths)throw Error('CANDIDATE_MISMATCH');
 console.log('[UPDATE] Instalando snapshot da main; sessao preservada.');
 updateCommand('git',['fetch','--depth=1','https://github.com/runnerbot1122-dev/runner-bot.git',targetCommit]);
 if(updateCommand('git',['rev-parse','FETCH_HEAD'],true)!==targetCommit)throw Error('FETCH_MISMATCH');
 if(updateCommand('git',['diff','--name-only',current,targetCommit],true).split('\n').sort().join('\n')!==[...changedPaths].sort().join('\n'))throw Error('UNEXPECTED_CHANGED_FILES');
 if(updateCommand('git',['status','--porcelain','--',...changedPaths,'package.json','package-lock.json'],true))throw Error('LOCAL_CHANGES_PRESENT');
 updateCommand('git',['checkout','--detach',targetCommit]);
 try{
   updateCommand(process.execPath,['--check','src/utils/aiLocalWhisper.js']);
   updateCommand(process.execPath,['--check','src/utils/aiVoiceConversation.js']);
   for(const p of [...playPaths,'src/utils/localGraphics.js','src/commands/member/grafico.js','src/commands/member/paleta.js','src/utils/progressiveTextPilot.js','src/utils/responseChannelContext.js','src/utils/aiProgressiveDelivery.js','src/utils/aiNaturalConversation.js','src/utils/aiRichNativePilot.js','src/utils/aiRichEngineV2.js','src/utils/aiRichShape.js','src/commands/owner/richteste.js','src/commands/owner/streamteste.js'])updateCommand(process.execPath,['--check',p]);
   updateCommand(process.execPath,['--test','tests/ai-rich-classic3.test.js','tests/ai-rich-shape.test.js','tests/ai-rich-engine-v2.test.js','tests/ai-rich-native-pilot.test.js','tests/ai-progressive-delivery.test.js','tests/progressive-text-pilot.test.js','tests/local-graphics.test.js','tests/ai-local-whisper.test.js','tests/ai-vision.test.js','tests/ai-audio.test.js','tests/ai-voice-conversation.test.js','tests/ai-voice-tts.test.js','tests/runner-media.test.js','tests/altare-boot-options.test.js']);
 }catch(e){
   updateCommand('git',['checkout','--detach',current]);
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
 // Leave the stored key untouched; do not send requests to an ineligible provider.
 delete env.GEMINI_API_KEY;
 const whisper=path.join(__dirname,'runner-local-models','whisper-v1.7.6');
 try{
   const {createHash}=require('node:crypto');
   const model=path.join(whisper,'ggml-tiny.bin'),bin=path.join(whisper,'whisper-cli');
   for(const f of [model,bin]){const st=fs.lstatSync(f);if(!st.isFile()||st.isSymbolicLink()||st.size<1||st.size>128*1024*1024)throw Error('WHISPER_FILE_INVALID');}
   const hash=createHash('sha1');for await(const b of fs.createReadStream(model))hash.update(b);
   if(hash.digest('hex')!=='bd577a113a864445d4c299885e0cb97d4ba92b5f')throw Error('WHISPER_MODEL_HASH');
   fs.accessSync(bin,fs.constants.X_OK);
   env.BOT_LOCAL_TRANSCRIPTION='true';env.RUNNER_LOCAL_WHISPER_DIR=whisper;
   console.log('[WHISPER] LOCAL_TRANSCRIPTION_ENABLED');
 }catch{console.warn('[WHISPER] LOCAL_TRANSCRIPTION_NOT_READY');}
 env.BOT_VOICE_TTS='false';
 env.BOT_AI_PROGRESSIVE_TEXT='true';
 console.log('[AI] PROGRESSIVE_COMPLETED_TEXT_ENABLED');
 console.log('[LAUNCH] Gemini desativado; transcricao local sem resposta gerativa.');
 console.log('[LAUNCH] Inicializando sessao local do Runner Bot.');
 const child=spawn(process.execPath,['index.js'],{cwd:dir,env,stdio:['ignore','inherit','inherit']});
 for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.on(signal,()=>{child.kill(signal);});
 child.on('error',()=>{console.error('[LAUNCH] CHILD_START_FAILED');process.exit(1);});
 child.on('exit',(code)=>process.exit(code??1));
}
main().catch(e=>{const message=String(e.code||e.message||'UNKNOWN');console.error('[LAUNCH] ALTARE_CONFIG_FAILED: '+(/^[A-Z0-9_]{1,60}$/.test(message)?message:'VERIFICATION_FAILED'));setInterval(()=>{},60000);});
