'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const sha = '5702786763b57fad93dee3e3443d738336ec89b6';
const repo = 'https://github.com/runnerbot1122-dev/runner-bot.git';
const dir = path.join(__dirname, 'runner-candidate-5702786');
const env = Object.fromEntries(['PATH','HOME','USER','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
env.CI = 'true';
env.GIT_TERMINAL_PROMPT = '0';
function run(cmd, args, cwd = dir) {
  console.log('[CHECK]', cmd, args.join(' '));
  const r = spawnSync(cmd, args, {cwd, env, stdio:'inherit', timeout:600000});
  if (r.error || r.status !== 0) throw new Error(cmd + ' failed: ' + (r.error?.code || r.status || r.signal));
}
try {
  console.log('[CHECK] WhatsApp DESATIVADO');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir);
    run('git', ['init']);
    run('git', ['remote','add','origin',repo]);
    run('git', ['fetch','--depth=1','origin',sha]);
    run('git', ['checkout','--detach','FETCH_HEAD']);
  }
  const head = spawnSync('git',['rev-parse','HEAD'],{cwd:dir,env,encoding:'utf8'});
  if (head.status !== 0 || head.stdout.trim() !== sha) throw new Error('Commit incorreto; nenhum arquivo sera sobrescrito');
  console.log('[CHECK] Commit confirmado:',sha);
  run('npm',['ci','--no-audit','--no-fund']);
  run('node',['--input-type=module','-e',"import {createCanvas} from 'canvas'; import sharp from 'sharp'; await import('@whiskeysockets/baileys'); createCanvas(2,2); await sharp({create:{width:2,height:2,channels:3,background:'white'}}).png().toBuffer(); console.log('BAILEYS_CANVAS_SHARP_OK');"]);
  console.log('[CHECK] ALTARE_INSTALL_OK');
} catch(e) { console.error('[CHECK] ALTARE_INSTALL_FAILED:', e.message); }
setInterval(()=>{},60000);
