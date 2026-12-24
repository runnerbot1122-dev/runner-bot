"use strict";
const {MAX_PLAINTEXT}=require("../utils/sessionVaultCrypto");
function failure(code){return Object.assign(new Error(code),{code});}
function safePart(value){return typeof value==="string"&&value.length>0&&value.length<=512&&!/[\x00-\x1f\x7f]/.test(value)&&!["__proto__","prototype","constructor"].includes(value);}
const BATCH_LIMIT=128;
async function openSegmentedAuth({vault,namespace,baileys,onFailure=()=>{},allowCreate=false}){
 if(!vault||typeof vault.readItems!=="function"||typeof vault.writeItems!=="function")throw failure("AUTH_SEGMENTED_REQUIRED");
 const {BufferJSON,proto}=baileys||{};
 if(typeof BufferJSON?.replacer!=="function"||typeof BufferJSON?.reviver!=="function"||typeof proto?.Message?.AppStateSyncKeyData?.fromObject!=="function")throw failure("AUTH_CODEC_UNAVAILABLE");
 const encode=value=>{
   const data=JSON.stringify(value,BufferJSON.replacer);
   if(typeof data!=="string")throw failure("AUTH_VALUE_INVALID");
   const bytes=Buffer.from(data);
   if(!bytes.length||bytes.length>MAX_PLAINTEXT)throw failure("AUTH_ITEM_SIZE");
   return bytes;
 };
 const decode=bytes=>{
   if(!Buffer.isBuffer(bytes)||bytes.length>MAX_PLAINTEXT||!bytes.length)throw failure("AUTH_ITEM_SIZE");
   try{return JSON.parse(bytes.toString("utf8"),BufferJSON.reviver);}
   catch{throw failure("AUTH_STATE_INVALID");}
 };
 const clone=value=>decode(encode(value));
 const first=await vault.readItems(namespace,["creds"]);
 let credsRow=first.get("creds");
 if(!credsRow){
   if(allowCreate!==true)throw failure("AUTH_STATE_MISSING");
   if(typeof baileys.initAuthCreds!=="function")throw failure("AUTH_CODEC_UNAVAILABLE");
   const initial=baileys.initAuthCreds();
   if(!initial||initial.registered!==false)throw failure("AUTH_STATE_INVALID");
   const bytes=encode(initial);
   const revisions=await vault.writeItems(namespace,[{key:"creds",expectedRevision:0,bytes}]);
   if(revisions.get("creds")!==1)throw failure("AUTH_VAULT_RESPONSE");
   credsRow={revision:1,bytes};
 }
 const creds=decode(credsRow.bytes);
 if(!creds||typeof creds!=="object"||Array.isArray(creds)||typeof creds.registered!=="boolean")throw failure("AUTH_STATE_INVALID");
 let credsRevision=credsRow.revision;
 let lastCreds=encode(creds);
 const cache=new Map();
 let tail=Promise.resolve(),stopped=null,closed=false;
 function stop(error){
   if(!stopped){
     stopped=failure(typeof error?.code==="string"&&/^(?:AUTH|VAULT)_[A-Z0-9_]{1,60}$/.test(error.code)?error.code:"AUTH_PERSISTENCE_FAILED");
     try{onFailure(stopped);}catch{}
   }
   return stopped;
 }
 function assertOpen(){if(stopped)throw stopped;if(closed)throw failure("AUTH_STORE_CLOSED");}
 function enqueue(fn){
   try{assertOpen();}catch(e){return Promise.reject(e);}
   const task=tail.then(async()=>{if(stopped)throw stopped;try{return await fn();}catch(e){throw stop(e);}});
   tail=task.catch(()=>{});
   return task;
 }
 function keyName(type,id){
   if(!safePart(type)||!safePart(id))throw failure("AUTH_KEY_INVALID");
   return "key:"+type.length+":"+type+":"+id;
 }
 async function hydrate(names){
   const missing=Array.from(new Set(names)).filter(n=>!cache.has(n));
   for(let i=0;i<missing.length;i+=32){
     const slice=missing.slice(i,i+32);
     const result=await vault.readItems(namespace,slice);
     if(!(result instanceof Map))throw failure("AUTH_VAULT_RESPONSE");
     for(const name of slice){
       const record=result.get(name);
       if(record){
         if(!Number.isInteger(record.revision)||record.revision<1)throw failure("AUTH_VAULT_RESPONSE");
         cache.set(name,{revision:record.revision,value:decode(record.bytes)});
       }else cache.set(name,{revision:0,value:null});
     }
   }
 }
 const keys={
   async get(type,ids){
     assertOpen();
     if(!safePart(type)||!Array.isArray(ids)||ids.some(id=>!safePart(id)))throw failure("AUTH_KEY_INVALID");
     return enqueue(async()=>{
     const names=ids.map(id=>keyName(type,id));
     await hydrate(names);
     const result=Object.create(null);
     for(let i=0;i<ids.length;i++){
       const value=cache.get(names[i]).value;
       if(value!==null){
         let cloned=clone(value);
         if(type==="app-state-sync-key")cloned=proto.Message.AppStateSyncKeyData.fromObject(cloned);
         result[ids[i]]=cloned;
       }
     }
     return result;
     });
   },
   set(data){
     let updates;
     try{
       assertOpen();
       if(!data||typeof data!=="object"||Array.isArray(data))throw failure("AUTH_KEY_INVALID");
       const normalized=Object.create(null);
       for(const [type,entries] of Object.entries(data)){
         if(!safePart(type)||!entries||typeof entries!=="object"||Array.isArray(entries))throw failure("AUTH_KEY_INVALID");
         normalized[type]=Object.create(null);
         for(const [id,value] of Object.entries(entries)){
           if(!safePart(id))throw failure("AUTH_KEY_INVALID");
           normalized[type][id]=value===undefined?null:clone(value);
         }
       }
       updates=normalized;
     }catch(e){return Promise.reject(stop(e));}
     return enqueue(async()=>{
       if(!updates||typeof updates!=="object"||Array.isArray(updates))throw failure("AUTH_KEY_INVALID");
       const desired=new Map();
       for(const [type,entries] of Object.entries(updates)){
         if(!safePart(type)||!entries||typeof entries!=="object"||Array.isArray(entries))throw failure("AUTH_KEY_INVALID");
         for(const [id,value] of Object.entries(entries)){
           const name=keyName(type,id);
           desired.set(name,value===undefined||value===null?null:value);
         }
       }
       if(!desired.size)return;
       if(desired.size>BATCH_LIMIT)throw failure("AUTH_BATCH_TOO_LARGE");
       await hydrate([...desired.keys()]);
       const batch=[];
       for(const [key,value] of desired){
         const record=cache.get(key);
         if(encode(value).equals(encode(record.value)))continue;
         batch.push({key,expectedRevision:record.revision,bytes:encode(value)});
       }
       if(!batch.length)return;
       const result=await vault.writeItems(namespace,batch);
       if(!(result instanceof Map)||result.size!==batch.length)throw failure("AUTH_VAULT_RESPONSE");
       for(const change of batch){
         const revision=result.get(change.key);
         if(!Number.isInteger(revision)||revision!==change.expectedRevision+1)throw failure("AUTH_VAULT_RESPONSE");
       }
       for(const change of batch)cache.set(change.key,{revision:result.get(change.key),value:clone(desired.get(change.key))});
     });
   }
 };
 function saveCreds(){
   let bytes;
   try{assertOpen();bytes=encode(creds);}catch(e){return Promise.reject(stop(e));}
   return enqueue(async()=>{
     if(bytes.equals(lastCreds))return;
     const result=await vault.writeItems(namespace,[{key:"creds",expectedRevision:credsRevision,bytes}]);
     const revision=result.get("creds");
     if(revision!==credsRevision+1)throw failure("AUTH_VAULT_RESPONSE");
     credsRevision=revision;lastCreds=bytes;
   });
 }
 async function close(){closed=true;await tail;if(stopped)throw stopped;}
 return {state:{creds,keys},saveCreds,close};
}
module.exports={openSegmentedAuth};
