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
  // npm 12 defaults to allow-git=none. Opt in only to the verified direct dependency.
  const pkg = JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(dir,'package-lock.json'),'utf8'));
  const gitEntries = Object.entries(lock.packages).filter(([k,v])=>/^(git|github:)/.test(v.resolved||''));
  if (pkg.dependencies.zqbaileys_helper !== 'github:zqdevelopers/zq_baileys_helper' ||
      gitEntries.length !== 1 || gitEntries[0][0] !== 'node_modules/zqbaileys_helper' ||
      gitEntries[0][1].resolved !== 'git+ssh://git@github.com/zqdevelopers/zq_baileys_helper.git#3c82153fdc1c07eef2f342fb3c80b8b32839e4ee')
    throw new Error('Dependencia Git inesperada; instalacao interrompida');
  console.log('[CHECK] npm 12: dependencia Git direta confirmada');
  const manifestPath = path.join(dir,'package.json');
  const originalManifest = fs.readFileSync(manifestPath,'utf8');
  const canvas = lock.packages['node_modules/canvas'];
  if (!canvas || canvas.version !== '3.2.3' || canvas.resolved !== 'https://registry.npmjs.org/canvas/-/canvas-3.2.3.tgz')
    throw new Error('Versao inesperada do Canvas; instalacao interrompida');
  if (pkg.allowScripts && Object.keys(pkg.allowScripts).length)
    throw new Error('Politica de scripts existente; revisar antes de alterar');
  // Only the exact Canvas version is approved, only in this isolated candidate.
  pkg.allowScripts = {'canvas@3.2.3':true};
  try {
    fs.writeFileSync(manifestPath, JSON.stringify(pkg,null,2)+'\n');
    console.log('[CHECK] Canvas 3.2.3: script de instalacao autorizado');
    run('npm',['ci','--allow-git=root','--foreground-scripts','--no-audit','--no-fund']);
    if (!fs.existsSync(path.join(dir,'node_modules/canvas/build/Release/canvas.node')))
      throw new Error('Canvas nao gerou canvas.node; conferir logs de prebuild-install/node-gyp');
  } finally {
    fs.writeFileSync(manifestPath,originalManifest);
  }
  run('node',['--input-type=module','-e',"import {createCanvas} from 'canvas'; import sharp from 'sharp'; await import('@whiskeysockets/baileys'); createCanvas(2,2); await sharp({create:{width:2,height:2,channels:3,background:'white'}}).png().toBuffer(); console.log('BAILEYS_CANVAS_SHARP_OK');"]);
  console.log('[CHECK] ALTARE_INSTALL_OK');
} catch(e) { console.error('[CHECK] ALTARE_INSTALL_FAILED:', e.message); }
setInterval(()=>{},60000);
