"use strict";
const path=require("node:path");
const {createSessionVault}=require("../src/utils/sessionVault");
const {readSnapshot}=require("../src/core/settingsVaultRuntime");
function error(code){return Object.assign(Error(code),{code});}
function namespaceFor(sessionId){
 if(typeof sessionId!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(sessionId))throw error("SETTINGS_SESSION_INVALID");
 return "settings:"+sessionId;
}
async function seedSettings({storageDir,sessionId,vault,apply=false}){
 const namespace=namespaceFor(sessionId);
 const bytes=readSnapshot(storageDir);
 if(!apply)return {status:"validated",bytes:bytes.length};
 if(!vault)throw error("SETTINGS_VAULT_REQUIRED");
 const lease=await vault.acquire(namespace);
 try{
   const existing=await lease.read(namespace);
   if(existing){
     if(existing.bytes.equals(bytes))return {status:"already_imported",revision:existing.revision};
     throw error("SETTINGS_DESTINATION_EXISTS");
   }
   const revision=await lease.write(namespace,bytes,0);
   const saved=await lease.read(namespace);
   if(!saved||saved.revision!==revision||!saved.bytes.equals(bytes))throw error("SETTINGS_VERIFICATION_FAILED");
   return {status:"imported",revision};
 }finally{
   await lease.release();
 }
}
async function main(){
 const [mode,storageDir,sessionId,...rest]=process.argv.slice(2);
 if(!["--check","--apply"].includes(mode)||!storageDir||!sessionId||rest.length)throw error("SETTINGS_USAGE");
 if(mode==="--apply"&&process.env.RUNNER_SETTINGS_IMPORT_APPROVED!=="yes")throw error("SETTINGS_APPROVAL_REQUIRED");
 const result=await seedSettings({storageDir:path.resolve(storageDir),sessionId,
   vault:mode==="--apply"?createSessionVault():undefined,apply:mode==="--apply"});
 console.log(JSON.stringify(result));
}
if(require.main===module){
 main().catch(e=>{
   const code=typeof e?.code==="string"&&/^(SETTINGS|VAULT)_[A-Z0-9_]+$/.test(e.code)?e.code:"SETTINGS_IMPORT_FAILED";
   console.error(code);process.exitCode=1;
 });
}
module.exports={seedSettings};
