"use strict";
const {MAX_PLAINTEXT}=require("../utils/sessionVaultCrypto");
function fault(code){return Object.assign(new Error(code),{code});}
const safeName=x=>typeof x==="string"&&x.length>0&&x.length<=512&&!/[\x00-\x1f\x7f]/.test(x)&&!["__proto__","prototype","constructor"].includes(x);

// Experimental authentication store. The caller must ensure one exclusive
// socket owner for the namespace before invoking this adapter.
async function openVaultAuth({vault,namespace,baileys,onFailure=()=>{},allowCreate=false}){
 if(!vault||typeof vault.read!=="function"||typeof vault.write!=="function")throw fault("AUTH_VAULT_REQUIRED");
 const {BufferJSON,initAuthCreds,proto}=baileys||{};
 if(typeof BufferJSON?.replacer!=="function"||typeof BufferJSON?.reviver!=="function"||typeof initAuthCreds!=="function"||typeof proto?.Message?.AppStateSyncKeyData?.fromObject!=="function")throw fault("AUTH_CODEC_UNAVAILABLE");
 function encode(x){
   const bytes=Buffer.from(JSON.stringify(x,BufferJSON.replacer));
   if(!bytes.length||bytes.length>MAX_PLAINTEXT)throw fault("AUTH_STATE_SIZE");
   return bytes;
 }
 function decode(bytes){
   try{return JSON.parse(bytes.toString("utf8"),BufferJSON.reviver);}
   catch{throw fault("AUTH_STATE_INVALID");}
 }
 const clone=x=>decode(encode(x));
 const row=await vault.read(namespace);
 let revision=row?.revision??0;
 let doc;
 if(row){
   doc=decode(row.bytes);
   if(doc?.version!==1||!doc.creds||typeof doc.creds!=="object"||Array.isArray(doc.creds)||!doc.keys||typeof doc.keys!=="object"||Array.isArray(doc.keys))throw fault("AUTH_STATE_INVALID");
 }else{
   if(!allowCreate)throw fault("AUTH_STATE_MISSING");
   doc={version:1,creds:initAuthCreds(),keys:{}};
 }
 let records=Object.create(null);
 for(const [type,values] of Object.entries(doc.keys)){
   if(!safeName(type)||!values||typeof values!=="object"||Array.isArray(values))throw fault("AUTH_STATE_INVALID");
   records[type]=Object.create(null);
   for(const [id,value] of Object.entries(values)){
     if(!safeName(id)||value===null||value===undefined)throw fault("AUTH_STATE_INVALID");
     records[type][id]=value;
   }
 }
 const creds=doc.creds;
 let tail=Promise.resolve(),failure=null,closed=false;
 function stop(error){
   if(!failure){
     failure=fault(typeof error?.code==="string"&&/^(?:VAULT|AUTH)_[A-Z0-9_]{1,60}$/.test(error.code)?error.code:"AUTH_PERSISTENCE_FAILED");
     try{onFailure(failure);}catch{}
   }
   return failure;
 }
 function check(){if(failure)throw failure;if(closed)throw fault("AUTH_STORE_CLOSED");}
 function enqueue(work){
   try{check();}catch(e){return Promise.reject(e);}
   const task=tail.then(async()=>{
     if(failure)throw failure;
     try{return await work();}catch(e){throw stop(e);}
   });
   tail=task.catch(()=>{});
   return task;
 }
 async function persist(nextKeys,nextCreds){
   const bytes=encode({version:1,creds:nextCreds,keys:nextKeys});
   revision=await vault.write(namespace,bytes,revision);
 }
 if(!row){
   // Store newly generated credentials before handing them to Baileys.
   await persist(records,clone(creds));
 }
 const keys={
   async get(type,ids){
     check();
     await tail;
     check();
     if(!safeName(type)||!Array.isArray(ids)||ids.some(id=>!safeName(id)))throw fault("AUTH_KEY_INVALID");
     const result=Object.create(null);
     for(const id of ids){
       const current=records[type]?.[id];
       if(current!==undefined){
         let value=clone(current);
         if(type==="app-state-sync-key")value=proto.Message.AppStateSyncKeyData.fromObject(value);
         result[id]=value;
       }
     }
     return result;
   },
   set(data){
     // Capture inputs synchronously before the library can mutate them.
     let updates,credsAtCall;
     try{check();updates=clone(data);credsAtCall=clone(creds);}
     catch(e){return Promise.reject(stop(e));}
     return enqueue(async()=>{
       if(!updates||typeof updates!=="object"||Array.isArray(updates))throw fault("AUTH_KEY_INVALID");
       const next=Object.assign(Object.create(null),records);
       for(const [type,values] of Object.entries(updates)){
         if(!safeName(type)||!values||typeof values!=="object"||Array.isArray(values))throw fault("AUTH_KEY_INVALID");
         const group=Object.assign(Object.create(null),records[type]);
         for(const [id,value] of Object.entries(values)){
           if(!safeName(id))throw fault("AUTH_KEY_INVALID");
           if(value===null||value===undefined)delete group[id];else group[id]=value;
         }
         if(Object.keys(group).length)next[type]=group;else delete next[type];
       }
       await persist(next,credsAtCall);
       records=next;
     });
   }
 };
 function saveCreds(){
   let captured;
   try{check();captured=clone(creds);}catch(e){return Promise.reject(stop(e));}
   return enqueue(()=>persist(records,captured));
 }
 async function close(){closed=true;await tail;if(failure)throw failure;}
 return {state:{creds,keys},saveCreds,close};
}
module.exports={openVaultAuth};
