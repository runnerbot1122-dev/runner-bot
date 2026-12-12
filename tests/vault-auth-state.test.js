"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {openVaultAuth}=require("../src/core/vaultAuthState");
const baileys={
 BufferJSON:{replacer:(k,v)=>v,reviver:(k,v)=>v?.type==="Buffer"?Buffer.from(v.data):v},
 initAuthCreds:()=>({registered:false,noiseKey:Buffer.from("synthetic")}),
 proto:{Message:{AppStateSyncKeyData:{fromObject:v=>({...v,decoded:true})}}}
};
function fixture(){
 let row=null;
 const vault={
   async read(){return row?{revision:row.revision,bytes:Buffer.from(row.bytes)}:null;},
   async write(namespace,bytes,revision){
     if(revision!==(row?.revision??0))throw Object.assign(Error("conflict"),{code:"VAULT_CONFLICT"});
     row={revision:revision+1,bytes:Buffer.from(bytes)};
     return row.revision;
   }
 };
 return {vault,open:opts=>openVaultAuth({vault,namespace:"fixture",baileys,...opts})};
}
test("empty vault fails closed unless new session is explicitly allowed",async()=>{
 const f=fixture();
 await assert.rejects(f.open(),{code:"AUTH_STATE_MISSING"});
 const a=await f.open({allowCreate:true});
 assert.equal(a.state.creds.registered,false);
 assert.deepEqual(a.state.creds.noiseKey,Buffer.from("synthetic"));
 await a.close();
});
test("credentials and binary signal keys survive a simulated restart",async()=>{
 const f=fixture(),a=await f.open({allowCreate:true});
 a.state.creds.registered=true;
 await a.saveCreds();
 await a.state.keys.set({"session":{"one":Buffer.from([3,1,4])},"app-state-sync-key":{"two":{keyData:Buffer.from([9])}}});
 await a.close();
 const b=await f.open();
 assert.equal(b.state.creds.registered,true);
 assert.deepEqual((await b.state.keys.get("session",["one","missing"])).one,Buffer.from([3,1,4]));
 assert.equal((await b.state.keys.get("session",["missing"])).missing,undefined);
 assert.deepEqual((await b.state.keys.get("app-state-sync-key",["two"])).two,{keyData:Buffer.from([9]),decoded:true});
 await b.state.keys.set({"session":{"one":null}});
 await b.close();
 const c=await f.open();
 assert.equal((await c.state.keys.get("session",["one"])).one,undefined);
 await c.close();
});
test("concurrent writes are serialized and captured before mutation",async()=>{
 const f=fixture(),a=await f.open({allowCreate:true});
 const payload={"pre-key":{"1":Buffer.from([1])}};
 const first=a.state.keys.set(payload);
 payload["pre-key"]["1"][0]=7;
 const second=a.state.keys.set({"pre-key":{"2":Buffer.from([2])}});
 await Promise.all([first,second]);
 const keys=await a.state.keys.get("pre-key",["1","2"]);
 assert.deepEqual(keys["1"],Buffer.from([1]));
 assert.deepEqual(keys["2"],Buffer.from([2]));
 await a.close();
});
test("stale writer fails closed and signals exactly once",async()=>{
 const f=fixture(),a=await f.open({allowCreate:true});
 let count=0;
 const b=await f.open({onFailure:()=>count++});
 await a.state.keys.set({"session":{"one":Buffer.from([1])}});
 await assert.rejects(b.state.keys.set({"session":{"two":Buffer.from([2])}}),{code:"VAULT_CONFLICT"});
 await assert.rejects(b.saveCreds(),{code:"VAULT_CONFLICT"});
 await assert.rejects(b.state.keys.get("session",["two"]),{code:"VAULT_CONFLICT"});
 assert.equal(count,1);
 await assert.rejects(b.close(),{code:"VAULT_CONFLICT"});
 await a.close();
 const c=await f.open();
 assert.deepEqual((await c.state.keys.get("session",["one"])).one,Buffer.from([1]));
 assert.equal((await c.state.keys.get("session",["two"])).two,undefined);
 await c.close();
});
test("invalid identifiers and corrupt documents never create replacement credentials",async()=>{
 const f=fixture(),a=await f.open({allowCreate:true});
 await assert.rejects(a.state.keys.get("session",["__proto__"]),{code:"AUTH_KEY_INVALID"});
 await a.close();
 const row=await f.vault.read();
 await f.vault.write("fixture",Buffer.from('{"version":999}'),row.revision);
 await assert.rejects(f.open({allowCreate:true}),{code:"AUTH_STATE_INVALID"});
 assert.equal((await f.vault.read()).revision,row.revision+1);
});
