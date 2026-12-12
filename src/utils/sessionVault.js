"use strict";
const {createVaultCrypto,MAX_ENVELOPE}=require("./sessionVaultCrypto");
function err(code){return Object.assign(new Error(code),{code});}

function createSessionVault({url=process.env.SUPABASE_URL,apiKey=process.env.SUPABASE_SECRET_KEY,key=process.env.SESSION_VAULT_KEY,fetchImpl=globalThis.fetch}={}){
 let base;
 try{base=new URL(url);}catch{throw err("VAULT_URL_INVALID");}
 if(base.protocol!=="https:"||!/^[a-z0-9-]+\.supabase\.co$/.test(base.hostname)||base.username||base.password||base.port||base.pathname!=="/"||base.search||base.hash)throw err("VAULT_URL_INVALID");
 if(typeof apiKey!=="string"||!/^sb_secret_[A-Za-z0-9_-]{20,}$/.test(apiKey))throw err("VAULT_API_KEY_INVALID");
 const crypto=createVaultCrypto(key);
 const endpoint=base.origin+"/rest/v1/runner_session_vault";
 async function request(method,params,body){
   const headers={apikey:apiKey,Accept:"application/json","Content-Type":"application/json",Prefer:"return=representation"};
   let response;
   try{
     response=await fetchImpl(endpoint+"?"+new URLSearchParams(params),{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(15000)});
   }catch{throw err("VAULT_NETWORK");}
   if(!response.ok){await response.body?.cancel().catch(()=>{});throw err(response.status===409?"VAULT_CONFLICT":"VAULT_HTTP_"+response.status);}
   if(!response.body)throw err("VAULT_RESPONSE");
   const reader=response.body.getReader(),parts=[];let size=0,done=false;
   try{
     for(;;){const p=await reader.read();if(p.done){done=true;break;}size+=p.value.length;if(size>MAX_ENVELOPE+4096)throw err("VAULT_RESPONSE_SIZE");parts.push(Buffer.from(p.value));}
     const rows=JSON.parse(Buffer.concat(parts).toString("utf8"));
     if(!Array.isArray(rows)||rows.length>1)throw err("VAULT_RESPONSE");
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
 return {read,write};
}
module.exports={createSessionVault};
