"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {vaultMode,openManagedVaultAuth}=require("../src/core/vaultAuthRuntime");
const baileys={
 BufferJSON:{replacer:(k,v)=>v,reviver:(k,v)=>v?.type==="Buffer"?Buffer.from(v.data):v},
 initAuthCreds:()=>{throw Error("unexpected new credentials");},
 proto:{Message:{AppStateSyncKeyData:{fromObject:v=>v}}}
};
function fixture({registered=true,missing=false}={}){
 const rows=new Map();
 if(!missing)rows.set("creds",{revision:1,bytes:Buffer.from(JSON.stringify({registered}))});
 const calls=[],timers=new Map();let active=true,failRenew=false,fatal=0;
 const lease={
   assertActive(){if(!active)throw Error("expired");},
   async renew(){calls.push("renew");if(failRenew)throw Error("renew failed");},
   async readItems(ns,keys){return new Map(keys.filter(k=>rows.has(k)).map(k=>[k,rows.get(k)]));},
   async writeItems(ns,changes){calls.push("write");const revisions=new Map();for(const ch of changes){const row=rows.get(ch.key);assert.equal(ch.expectedRevision,row?.revision??0);const revision=ch.expectedRevision+1;rows.set(ch.key,{revision,bytes:ch.bytes});revisions.set(ch.key,revision);}return revisions;},
   async release(){calls.push("release");active=false;return true;}
 };
 return {calls,timers,expire(){active=false;},failRenew(){failRenew=true;},fatalCount:()=>fatal,
   open:(options={})=>openManagedVaultAuth({namespace:"fixture",baileys,...options,vault:{acquire:async()=>lease},onFatal:()=>fatal++,
    setIntervalFn:(fn,ms)=>{timers.set(ms,fn);return ms;},clearIntervalFn:ms=>timers.delete(ms)})};
}
test("local mode stays default and remote mode requires exactly one configured session",()=>{
 assert.equal(vaultMode({}),null);
 assert.equal(vaultMode({RUNNER_AUTH_STORE:"local"}),null);
 assert.throws(()=>vaultMode({RUNNER_AUTH_STORE:"supabase"}),/AUTH_SESSION_ID_INVALID/);
 assert.throws(()=>vaultMode({RUNNER_AUTH_STORE:"supabase",RUNNER_VAULT_SESSION_ID:"../bad"}),/AUTH_SESSION_ID_INVALID/);
 assert.throws(()=>vaultMode({RUNNER_AUTH_STORE:"supabase",RUNNER_VAULT_SESSION_ID:"fixture",BOT_DEV_POLL_ACCEPTANCE:"true"}),/AUTH_CANARY_UNSUPPORTED/);
 assert.deepEqual(vaultMode({RUNNER_AUTH_STORE:"supabase",RUNNER_VAULT_SESSION_ID:"fixture"}),{id:"fixture",namespace:"baileys:fixture"});
});
test("managed auth renews lease and drains writes before release",async()=>{
 const f=fixture(),a=await f.open();
 assert.equal(a.state.creds.registered,true);
 await f.timers.get(20000)();
 const w=a.state.keys.set({session:{key:Buffer.from("fixture")}});
 await Promise.all([w.catch(()=>{}),a.close()]);
 assert.deepEqual(f.calls,["renew","write","release"]);
 assert.equal(f.timers.size,0);
 assert.equal(f.fatalCount(),0);
 await a.close();
 assert.equal(f.calls.filter(c=>c==="release").length,1);
});
test("failed renewal or expiry stops the runtime without prematurely releasing the lease",async()=>{
 for(const mode of ["renew","expiry"]){
   const f=fixture(),a=await f.open();
   if(mode==="renew"){f.failRenew();await f.timers.get(20000)();}
   else{f.expire();f.timers.get(1000)();}
   assert.equal(f.fatalCount(),1);
   assert.equal(f.timers.size,0);
   await assert.rejects(a.saveCreds(),/AUTH_RUNTIME_STOPPED/);
   await a.close();
   assert.equal(f.calls.includes("release"),false);
 }
});
test("missing or revoked credentials do not generate a new account",async()=>{
 for(const options of [{missing:true},{registered:false}]){
   const f=fixture(options);
   await assert.rejects(f.open(),/AUTH_STATE_MISSING|AUTH_SESSION_UNREGISTERED/);
   assert.deepEqual(f.calls,["release"]);
   assert.equal(f.timers.size,0);
 }
});

test("explicit initialization retains lease and persists fresh synthetic state",async()=>{
 const f=fixture({missing:true});
 const a=await f.open({allowCreate:true,baileys:{...baileys,initAuthCreds:()=>({registered:false,synthetic:true})}});
 assert.equal(a.state.creds.registered,false);
 assert.deepEqual(f.calls,["write"]);
 await a.close();
 assert.deepEqual(f.calls,["write","release"]);
 assert.equal(f.timers.size,0);
});
