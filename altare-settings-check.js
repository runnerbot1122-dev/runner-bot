'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {parseEnv} = require('node:util');
const {spawnSync} = require('node:child_process');
const dir = path.join(__dirname,'runner-candidate-5702786');
const configPath = path.join(__dirname,'.altare-preflight.env');
const keys = ['SUPABASE_URL','SUPABASE_SECRET_KEY','SESSION_VAULT_KEY','RUNNER_VAULT_SESSION_ID'];
async function main(){
  console.log('[SETTINGS] WhatsApp DESATIVADO; somente leitura remota');
  const head=spawnSync('git',['rev-parse','HEAD'],{cwd:dir,encoding:'utf8'});
  if(head.status!==0 || head.stdout.trim()!=='5702786763b57fad93dee3e3443d738336ec89b6') throw Error('CANDIDATE_MISMATCH');
  const stat=await fs.lstat(configPath);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16384)throw Error('CONFIG_INVALID');
  if((stat.mode&0o077)!==0)throw Error('CONFIG_PERMISSIONS');
  const cfg=parseEnv(await fs.readFile(configPath,'utf8'));
  const missing=keys.filter(k=>!cfg[k]);
  if(missing.length){console.log('[SETTINGS] Variaveis ausentes: '+missing.join(', '));throw Error('CONFIG_MISSING');}
  const {settingsMode}=require(path.join(dir,'src/core/settingsStoragePath'));
  const {createSessionVault}=require(path.join(dir,'src/utils/sessionVault'));
  const {readSnapshot,restoreSnapshot}=require(path.join(dir,'src/core/settingsVaultRuntime'));
  const {verifySettings}=require(path.join(dir,'scripts/render-entrypoint'));
  const remote=settingsMode({RUNNER_SETTINGS_STORE:'supabase',RUNNER_AUTH_STORE:'local',RUNNER_VAULT_SESSION_ID:cfg.RUNNER_VAULT_SESSION_ID});
  const vault=createSessionVault({url:cfg.SUPABASE_URL,apiKey:cfg.SUPABASE_SECRET_KEY,key:cfg.SESSION_VAULT_KEY});
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'altare-settings-'));
  try {
    const r=await verifySettings({vault,namespace:remote.namespace,storageDir:tmp,readSnapshot,restoreSnapshot});
    console.log('[SETTINGS] Snapshot restaurado e verificado em diretorio temporario; revisao '+r.revision);
    console.log('[SETTINGS] ALTARE_SETTINGS_OK');
  }finally{await fs.rm(tmp,{recursive:true,force:true});}
}
main().catch(e=>{const known=['CANDIDATE_MISMATCH','CONFIG_INVALID','CONFIG_PERMISSIONS','CONFIG_MISSING']; const code=known.includes(e.message)?e.message:(typeof e.code==='string'&&/^[A-Z0-9_]{1,50}$/.test(e.code)?e.code:'VERIFICATION_FAILED');console.error('[SETTINGS] ALTARE_SETTINGS_FAILED: '+code);});
setInterval(()=>{},60000);
