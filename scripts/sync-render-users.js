"use strict";
const {createHash}=require("node:crypto");
const {isDeepStrictEqual}=require("node:util");
const {FILES,readSnapshot}=require("../src/core/settingsVaultRuntime");
const {createSessionVault}=require("../src/utils/sessionVault");
const hash=b=>createHash("sha256").update(b).digest("hex");
function fail(code){throw Object.assign(Error(code),{code});}
function parse(bytes){
 const d=JSON.parse(bytes.toString("utf8"));
 if(d?.version!==2||!d.files||Object.keys(d.files).length!==FILES.length)fail("SETTINGS_FORMAT");
 for(const n of FILES)if(!d.files[n]||typeof d.files[n]!=="object"||Array.isArray(d.files[n]))fail("SETTINGS_FORMAT");
 return d;
}
async function syncUsers({storageDir,sessionId,vault,apply=false,expectedRemote,expectedSource}){
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(sessionId||""))fail("SETTINGS_SESSION_INVALID");
 const namespace="settings:"+sessionId;
 const source=readSnapshot(storageDir),src=parse(source);
 const inspect=row=>{
   if(!row)fail("SETTINGS_SNAPSHOT_MISSING");
   const dst=parse(row.bytes);
   const changed=FILES.filter(n=>!isDeepStrictEqual(src.files[n],dst.files[n]));
   return {changed,revision:row.revision,sourceHash:hash(source),remoteHash:hash(row.bytes)};
 };
 if(!apply)return {status:"preview",...inspect(await vault.read(namespace))};
 if(!/^[a-f0-9]{64}$/.test(expectedRemote||"")||!/^[a-f0-9]{64}$/.test(expectedSource||""))fail("SETTINGS_EXPECTED_HASH_REQUIRED");
 const lease=await vault.acquire(namespace);
 try{
   const row=await lease.read(namespace), info=inspect(row);
   if(info.remoteHash!==expectedRemote||info.sourceHash!==expectedSource)fail("SETTINGS_HASH_CHANGED");
   if(info.changed.length===0)return {status:"already_synced",revision:row.revision};
   if(info.changed.length!==1||info.changed[0]!=="users.json")fail("SETTINGS_OTHER_FILES_CHANGED");
   const backupKey=namespace+":backup:"+row.revision+":"+info.remoteHash;
   const oldBackup=await vault.read(backupKey);
   if(!oldBackup)await vault.write(backupKey,row.bytes,0);
   const backup=await vault.read(backupKey);
   if(!backup||!backup.bytes.equals(row.bytes))fail("SETTINGS_BACKUP_FAILED");
   if(!readSnapshot(storageDir).equals(source))fail("SETTINGS_SOURCE_CHANGED");
   await lease.renew();
   const next=parse(row.bytes);
   next.files["users.json"]=src.files["users.json"];
   const bytes=Buffer.from(JSON.stringify(next));
   const revision=await lease.write(namespace,bytes,row.revision);
   const saved=await lease.read(namespace);
   if(!saved||saved.revision!==revision||!saved.bytes.equals(bytes))fail("SETTINGS_VERIFICATION_FAILED");
   return {status:"synced",revision,backupRevision:row.revision,sha256:hash(bytes),sourceUnchanged:readSnapshot(storageDir).equals(source)};
 }finally{await lease.release();}
}
async function main(){
 const [mode,storageDir,sessionId,expectedRemote,expectedSource,...rest]=process.argv.slice(2);
 if(!["--preview","--apply"].includes(mode)||!storageDir||!sessionId||rest.length)fail("SETTINGS_USAGE");
 if(mode==="--apply"&&process.env.RUNNER_SETTINGS_IMPORT_APPROVED!=="yes")fail("SETTINGS_APPROVAL_REQUIRED");
 console.log(JSON.stringify(await syncUsers({storageDir,sessionId,vault:createSessionVault(),apply:mode==="--apply",expectedRemote,expectedSource})));
}
if(require.main===module)main().catch(e=>{console.error(/^(SETTINGS|VAULT)_[A-Z0-9_]+$/.test(e?.code||"")?e.code:"SETTINGS_SYNC_FAILED");process.exitCode=1;});
module.exports={syncUsers};
