'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const dir=path.join(__dirname,'runner-candidate-5702786');
const old='5702786763b57fad93dee3e3443d738336ec89b6', target='fe346e4768e2a1fa13119ebf2481519be5130f68';
const env=Object.fromEntries(['PATH','HOME','USER','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
env.CI='true';env.GIT_TERMINAL_PROMPT='0';
function run(cmd,args,capture=false){
 const r=spawnSync(cmd,args,{cwd:dir,env,encoding:'utf8',stdio:capture?['ignore','pipe','pipe']:'inherit',timeout:180000});
 if(r.error||r.status!==0)throw Error(cmd+' failed: '+(r.error?.code||r.status||r.signal));
 return capture?r.stdout.trim():undefined;
}
try{
 console.log('[UPDATE] WhatsApp DESATIVADO; sem leitura de credenciais');
 const head=run('git',['rev-parse','HEAD'],true);
 if(head!==old&&head!==target)throw Error('UNEXPECTED_CURRENT_COMMIT');
 if(head===old){
   run('git',['fetch','--depth=1','https://github.com/runnerbot1122-dev/runner-bot.git',target]);
   if(run('git',['rev-parse','FETCH_HEAD'],true)!==target)throw Error('FETCH_MISMATCH');
   const expected=['src/core/altareBootOptions.js','src/core/manager.js','tests/altare-boot-options.test.js'].sort().join('\n');
   const changed=run('git',['diff','--name-only',old,target],true).split('\n').sort().join('\n');
   if(changed!==expected)throw Error('UNEXPECTED_CHANGED_FILES');
   if(run('git',['status','--porcelain','--','src/core/manager.js','src/core/altareBootOptions.js','tests/altare-boot-options.test.js','package.json','package-lock.json'],true))throw Error('LOCAL_CHANGES_PRESENT');
   run('git',['checkout','--detach',target]);
 }
 if(run('git',['rev-parse','HEAD'],true)!==target)throw Error('UPDATE_MISMATCH');
 console.log('[UPDATE] Commit confirmado: '+target);
 run('node',['--check','src/core/manager.js']);
 run('node',['--test','tests/altare-boot-options.test.js']);
 run('node',['--input-type=module','-e',"import {createCanvas} from 'canvas'; import sharp from 'sharp'; await import('@whiskeysockets/baileys'); createCanvas(2,2); await sharp({create:{width:2,height:2,channels:3,background:'white'}}).png().toBuffer(); console.log('[UPDATE] DEPENDENCIES_OK');"]);
 console.log('[UPDATE] ALTARE_UPDATE_OK');
}catch(e){console.error('[UPDATE] ALTARE_UPDATE_FAILED: '+e.message);}
setInterval(()=>{},60000);
