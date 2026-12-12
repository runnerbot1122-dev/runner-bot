"use strict";
const {createVaultCrypto,MAX_ENVELOPE}=require("./sessionVaultCrypto");
const {randomUUID}=require("node:crypto");
const {performance}=require("node:perf_hooks");
function err(code){return Object.assign(new Error(code),{code});}

function createSessionVault({url=process.env.SUPABASE_URL,apiKey=process.env.SUPABASE_SECRET_KEY,key=process.env.SESSION_VAULT_KEY,fetchImpl=globalThis.fetch}={}){
 let base;
 try{base=new URL(url);}catch{throw err("VAULT_URL_INVALID");}
 if(base.protocol!=="https:"||!/^[a-z0-9-]+\.supabase\.co$/.test(base.hostname)||base.username||base.password||base.port||base.pathname!=="/"||base.search||base.hash)throw err("VAULT_URL_INVALID");
 if(typeof apiKey!=="string"||!/^sb_secret_[A-Za-z0-9_-]{20,}$/.test(apiKey))throw err("VAULT_API_KEY_INVALID");
 const crypto=createVaultCrypto(key);
 const endpoint=base.origin+"/rest/v1/runner_session_vault";
 async function request(method,params,body,rpc=null){
   const headers={apikey:apiKey,Accept:"application/json","Content-Type":"application/json",Prefer:"return=representation"};
   let response;
   try{
     response=await fetchImpl((rpc?base.origin+"/rest/v1/rpc/"+rpc:endpoint)+"?"+new URLSearchParams(params),{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(15000)});
   }catch{throw err("VAULT_NETWORK");}
   if(!response.ok){await response.body?.cancel().catch(()=>{});throw err(response.status===409?"VAULT_CONFLICT":"VAULT_HTTP_"+response.status);}
   if(!response.body)throw err("VAULT_RESPONSE");
   const reader=response.body.getReader(),parts=[];let size=0,done=false;
   try{
     for(;;){const p=await reader.read();if(p.done){done=true;break;}size+=p.value.length;if(size>MAX_ENVELOPE+4096)throw err("VAULT_RESPONSE_SIZE");parts.push(Buffer.from(p.value));}
     const rows=JSON.parse(Buffer.concat(parts).toString("utf8"));
     if(rpc){if(typeof rows!=="boolean"&&!Number.isSafeInteger(rows))throw err("VAULT_RESPONSE");}
     else if(!Array.isArray(rows)||rows.length>1)throw err("VAULT_RESPONSE");
     return rows;
   }catch(e){throw e?.code?e:err("VAULT_RESPONSE");}
   finally{if(!done)await reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 async function read(namespace){
   const slot=crypto.slot(namespace);
   const rows=await request("GET",{slot:"eq."+slot,select:"slot,revision,envelope",limit:"1"});
   if(!rows.length)return null;
   const row=rows[0];
   if(row.slot!==slot)throw err("VAULT_RESPONSE");
   return {revision:row.revision,bytes:crypto.open(slot,row.revision,row.envelope)};
 }
 async function write(namespace,bytes,expectedRevision){
   if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=2147483647)throw err("VAULT_REVISION_INVALID");
   const slot=crypto.slot(namespace),revision=expectedRevision+1;
   const envelope=crypto.seal(slot,revision,bytes);
   const values={revision,envelope,updated_at:new Date().toISOString()};
   const rows=expectedRevision===0?
     await request("POST",{select:"slot,revision"},{slot,...values}):
     await request("PATCH",{slot:"eq."+slot,revision:"eq."+expectedRevision,select:"slot,revision"},values);
   if(rows.length!==1)throw err("VAULT_CONFLICT");
   if(rows[0].slot!==slot||rows[0].revision!==revision)throw err("VAULT_RESPONSE");
   return revision;
 }
 async function acquire(namespace){
   const slot=crypto.slot(namespace),holder=randomUUID();
   const call=(name,extra={})=>request("POST",{}, {p_slot:slot,p_holder:holder,...extra},name);
   let deadline=performance.now()+70000;
   if(await call("runner_lease_claim")!==true)throw err("VAULT_LEASE_BUSY");
   let ended=false,lost=false;
   function check(){
     if(ended||lost||performance.now()>=deadline){lost=true;throw err("VAULT_LEASE_LOST");}
   }
   function validateNamespace(value){if(value!==namespace)throw err("VAULT_SLOT_INVALID");}
   let tail=Promise.resolve();
   function serialized(fn){
     const task=tail.then(async()=>{check();try{const value=await fn();check();return value;}catch(e){lost=true;throw e;}});
     tail=task.catch(()=>{});
     return task;
   }
   async function renew(){
     return serialized(async()=>{
       const next=performance.now()+70000;
       if(await call("runner_lease_renew")!==true)throw err("VAULT_LEASE_LOST");
       check();deadline=next;
       return true;
     });
   }
   async function fencedWrite(name,bytes,expectedRevision){
     validateNamespace(name);
     if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=2147483647)throw err("VAULT_REVISION_INVALID");
     const revision=expectedRevision+1,envelope=crypto.seal(slot,revision,bytes);
     return serialized(async()=>{
       const result=await call("runner_vault_fenced_write",{p_expected:expectedRevision,p_envelope:envelope});
       if(result!==revision)throw err("VAULT_RESPONSE");
       return result;
     });
   }
   function fencedRead(name){validateNamespace(name);return serialized(()=>read(name));}
   async function release(){
     if(ended)return false;
     ended=true;
     await tail;
     return (await call("runner_lease_release"))===true;
   }
   check();
   return {read:fencedRead,write:fencedWrite,renew,release,assertActive:check};
 }
 return {read,write,acquire};
}
module.exports={createSessionVault};
