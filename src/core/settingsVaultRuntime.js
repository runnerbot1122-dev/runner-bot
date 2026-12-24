"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {MAX_PLAINTEXT}=require("../utils/sessionVaultCrypto");
const {createSessionVault}=require("../utils/sessionVault");
const FILES=Object.freeze(["groups.json","users.json","scheduledTasks.json","block-rules.json","security-groups.json"]);
function fault(code){return Object.assign(Error(code),{code});}
function validateDocument(doc){
 if(!doc||doc.version!==2||!doc.files||Object.keys(doc.files).length!==FILES.length)throw fault("SETTINGS_FORMAT");
 for(const name of FILES){
   const value=doc.files[name];
   if(!value||typeof value!=="object"||Array.isArray(value))throw fault("SETTINGS_FORMAT");
 }
 return doc;
}
function encode(doc){
 const bytes=Buffer.from(JSON.stringify(validateDocument(doc)));
 if(!bytes.length||bytes.length>MAX_PLAINTEXT)throw fault("SETTINGS_SIZE");
 return bytes;
}
function decode(bytes){
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_PLAINTEXT)throw fault("SETTINGS_SIZE");
 try{return validateDocument(JSON.parse(bytes.toString("utf8")));}
 catch{throw fault("SETTINGS_FORMAT");}
}
function readSnapshot(storageDir){
 const files=Object.create(null);
 let total=0;
 for(const name of FILES){
   const target=path.join(storageDir,name);
   const stat=fs.lstatSync(target);
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_PLAINTEXT||total+stat.size>MAX_PLAINTEXT)throw fault("SETTINGS_FILE_INVALID");
   const fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
   try{
     const size=fs.fstatSync(fd).size;
     if(size>MAX_PLAINTEXT||total+size>MAX_PLAINTEXT)throw fault("SETTINGS_SIZE");
     const data=Buffer.alloc(size+1),read=fs.readSync(fd,data,0,data.length,0);
     if(read!==size)throw fault("SETTINGS_FILE_CHANGED");
     total+=read;
     files[name]=JSON.parse(data.subarray(0,read).toString("utf8"));
   }finally{fs.closeSync(fd);}
 }
 return encode({version:2,files});
}
function restoreSnapshot(storageDir,bytes){
 const {files}=decode(bytes);
 fs.mkdirSync(storageDir,{recursive:true,mode:0o700});
 const dir=fs.lstatSync(storageDir);
 if(!dir.isDirectory()||dir.isSymbolicLink())throw fault("SETTINGS_DIRECTORY_INVALID");
 // Never replace a local database without an explicitly prepared empty target.
 for(const name of FILES){
   const target=path.join(storageDir,name);
   try{fs.lstatSync(target);throw fault("SETTINGS_TARGET_NOT_EMPTY");}
   catch(e){if(e.code!=="ENOENT")throw e;}
 }
 const created=[];
 try{
   for(const name of FILES){
     const target=path.join(storageDir,name),tmp=path.join(storageDir,"."+randomUUID()+".tmp");
     try{
       fs.writeFileSync(tmp,JSON.stringify(files[name],null,4),{flag:"wx",mode:0o600});
       fs.linkSync(tmp,target);
       created.push(target);
     }finally{try{fs.unlinkSync(tmp);}catch(e){if(e.code!=="ENOENT")throw e;}}
   }
 }catch(e){
   for(const target of created){try{fs.unlinkSync(target);}catch{}}
   throw e;
 }
}
async function openSettingsVault({namespace,storageDir,vault=createSessionVault(),onFatal=()=>process.exit(1),setIntervalFn=setInterval,clearIntervalFn=clearInterval}){
 const lease=await vault.acquire(namespace);
 let timer,renewTimer,guardTimer,closed=false,fatal=false,closing=false,tail=Promise.resolve(),scheduled=false;
 let revision,previous,closeTask;
 function clear(){for(const t of [timer,renewTimer,guardTimer])if(t!==undefined)clearIntervalFn(t);}
 function abort(){if(!fatal){fatal=true;clear();onFatal("SETTINGS_VAULT_FATAL");}}
 function check(){if(fatal||closed)throw fault("SETTINGS_STOPPED");lease.assertActive();}
 async function flush(){
   check();
   const bytes=readSnapshot(storageDir);
   if(bytes.equals(previous))return false;
   revision=await lease.write(namespace,bytes,revision);
   previous=bytes;
   check();
   return true;
 }
 function queue(work){
   const task=tail.then(async()=>{try{check();return await work();}catch(e){abort();throw e;}});
   tail=task.catch(()=>{});
   return task;
 }
 try{
   const row=await lease.read(namespace);
   if(!row)throw fault("SETTINGS_SNAPSHOT_MISSING");
   revision=row.revision;
   previous=encode(decode(row.bytes));
   restoreSnapshot(storageDir,previous);
   check();
   timer=setIntervalFn(()=>{
     if(closing||fatal||scheduled)return;
     scheduled=true;
     queue(flush).catch(()=>{}).finally(()=>{scheduled=false;});
   },5000);
   renewTimer=setIntervalFn(()=>{if(!closing&&!fatal)lease.renew().catch(abort);},20000);
   guardTimer=setIntervalFn(()=>{if(!closing&&!fatal){try{check();}catch{abort();}}},1000);
 }catch(e){
   clear();
   try{await lease.release();}catch{}
   throw e;
 }
 function close(){
   if(closeTask)return closeTask;
   closing=true;clear();
   closeTask=(async()=>{
     await tail;
     if(fatal)return;
     try{await flush();if(await lease.release()!==true)throw fault("SETTINGS_LEASE_RELEASE_FAILED");closed=true;}catch(e){abort();throw e;}
   })();
   return closeTask;
 }
 return {flush:()=>closing||closed?Promise.reject(fault("SETTINGS_STOPPED")):queue(flush),close,assertActive:check};
}
module.exports={FILES,readSnapshot,restoreSnapshot,openSettingsVault};
