'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const dir=path.join(__dirname,'runner-candidate-5702786');
const sdk=path.join(__dirname,'runner-sdk-3.20.3');
const env=Object.fromEntries(['PATH','HOME','USER','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
env.CI='true';env.GIT_TERMINAL_PROMPT='0';
function run(cmd,args,cwd=dir){
  const r=spawnSync(cmd,args,{cwd,env,stdio:'inherit',timeout:600000});
  if(r.error||r.status!==0)throw Error(cmd+' failed: '+(r.error?.code||r.status||r.signal));
}
try{
  console.log('[RUNTIME] WhatsApp DESATIVADO; sem acesso a credenciais');
  const head=spawnSync('git',['rev-parse','HEAD'],{cwd:dir,env,encoding:'utf8'});
  if(head.status!==0||head.stdout.trim()!=='5702786763b57fad93dee3e3443d738336ec89b6')throw Error('CANDIDATE_MISMATCH');
  const binary=path.join(dir,'vendor/yt-dlp/linux-x64/yt-dlp');
  if(process.platform!=='linux'||process.arch!=='x64'||!fs.statSync(binary).isFile())throw Error('YTDLP_BINARY_MISSING');
  const tracked=spawnSync('git',['rev-parse','HEAD:vendor/yt-dlp/linux-x64/yt-dlp'],{cwd:dir,env,encoding:'utf8'});
  const actual=spawnSync('git',['hash-object',binary],{cwd:dir,env,encoding:'utf8'});
  if(tracked.status!==0||actual.status!==0||tracked.stdout.trim()!==actual.stdout.trim())throw Error('YTDLP_INTEGRITY_FAILED');
  fs.chmodSync(binary,0o755);
  run(binary,['--version']);
  console.log('[RUNTIME] YTDLP_OK');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'runner-media-check-'));
  try{
    const audio=path.join(tmp,'sample.mp3');
    run('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a','libmp3lame',audio]);
    run('ffprobe',['-v','error','-show_entries','format=format_name,duration','-of','json',audio]);
    console.log('[RUNTIME] FFMPEG_FFPROBE_OK');
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
  fs.mkdirSync(sdk,{recursive:true});
  run('npm',['install','--prefix',sdk,'--save-exact','--ignore-scripts','--no-audit','--no-fund','railway@3.20.3']);
  const pkg=JSON.parse(fs.readFileSync(path.join(sdk,'node_modules/railway/package.json'),'utf8'));
  if(pkg.version!=='3.20.3')throw Error('SDK_VERSION_MISMATCH');
  const target=path.join(sdk,'node_modules/railway'),link=path.join(dir,'node_modules/railway');
  try{const st=fs.lstatSync(link);if(!st.isSymbolicLink()||fs.realpathSync(link)!==fs.realpathSync(target))throw Error('SDK_PATH_CONFLICT');}
  catch(e){if(e.code!=='ENOENT')throw e;fs.symlinkSync(target,link,'dir');}
  run('node',['--input-type=module','-e',"import {Sandbox} from 'railway'; if(typeof Sandbox.create!=='function')process.exit(1); console.log('[RUNTIME] RAILWAY_SDK_OK');"]);
  console.log('[RUNTIME] ALTARE_RUNTIME_OK');
}catch(e){console.error('[RUNTIME] ALTARE_RUNTIME_FAILED: '+e.message);}
setInterval(()=>{},60000);
