"use strict";
const {createSessionVault}=require("../utils/sessionVault");
const {openSegmentedAuth}=require("./vaultAuthSegmented");

function vaultMode(env=process.env){
 const mode=env.RUNNER_AUTH_STORE||"local";
 if(mode!=="local"&&mode!=="supabase")throw Error("AUTH_STORE_INVALID");
 if(mode==="local")return null;
 const id=env.RUNNER_VAULT_SESSION_ID;
 if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw Error("AUTH_SESSION_ID_INVALID");
 if(env.BOT_DEV_POLL_ACCEPTANCE==="true"||env.BOT_DEV_POLL_NATIVE_BASELINE==="true")throw Error("AUTH_CANARY_UNSUPPORTED");
 return {id,namespace:"baileys:"+id};
}

async function openManagedVaultAuth({namespace,baileys,allowCreate=false,vault=createSessionVault(),onFatal=()=>process.exit(1),setIntervalFn=setInterval,clearIntervalFn=clearInterval}){
 const lease=await vault.acquire(namespace);
 let auth=null,closed=false,fatal=false,renewing=false,renewTimer,guardTimer,closeTask;
 function clearTimers(){
   if(renewTimer!==undefined)clearIntervalFn(renewTimer);
   if(guardTimer!==undefined)clearIntervalFn(guardTimer);
 }
 function abort(){
   if(fatal)return;
   fatal=true;
   clearTimers();
   // Do not release a lease while an old socket may remain connected.
   onFatal("AUTH_VAULT_FATAL");
 }
 function check(){
   if(fatal||closed)throw Error("AUTH_RUNTIME_STOPPED");
   try{lease.assertActive();}catch(e){abort();throw e;}
 }
 async function renew(){
   if(closed||fatal||renewing)return;
   renewing=true;
   try{await lease.renew();}catch{abort();}finally{renewing=false;}
 }
 try{
   renewTimer=setIntervalFn(renew,20000);
   guardTimer=setIntervalFn(()=>{if(!closed&&!fatal){try{check();}catch{}}},1000);
   auth=await openSegmentedAuth({vault:lease,namespace,baileys,onFailure:abort,allowCreate:allowCreate===true});
   check();
   if(auth.state.creds.registered!==true&&allowCreate!==true)throw Error("AUTH_SESSION_UNREGISTERED");
 }catch(e){
   clearTimers();
   if(!fatal){try{await auth?.close();}catch{}try{await lease.release();}catch{}}
   throw e;
 }
 const state={creds:auth.state.creds,keys:{
   get:async(...args)=>{check();const v=await auth.state.keys.get(...args);check();return v;},
   set:async(...args)=>{check();await auth.state.keys.set(...args);check();}
 }};
 async function saveCreds(){check();await auth.saveCreds();check();}
 // Called only once the transport is closed. Drain pending writes before release.
 function close(){
   if(closeTask)return closeTask;
   closed=true;clearTimers();
   closeTask=(async()=>{
     if(fatal)return;
     try{await auth.close();if(!fatal)await lease.release();}
     catch{abort();}
   })();
   return closeTask;
 }
 return {state,saveCreds,close,abort,assertActive:check};
}
module.exports={vaultMode,openManagedVaultAuth};
