"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {seedSettings}=require("../scripts/import-render-settings");
function fixture(t){
 const storageDir=fs.mkdtempSync(path.join(os.tmpdir(),"settings-import-"));
 t.after(()=>fs.rmSync(storageDir,{recursive:true,force:true}));
 for(const name of ["groups.json","users.json","scheduledTasks.json","block-rules.json","security-groups.json"])fs.writeFileSync(path.join(storageDir,name),"{}");
 let row=null,release=0,writes=0;
 const vault={async acquire(ns){
   assert.equal(ns,"settings:fixture");
   return {async read(){return row;},async write(n,bytes,rev){assert.equal(rev,0);writes++;row={revision:1,bytes:Buffer.from(bytes)};return 1;},async release(){release++;return true;}};
 }};
 return {storageDir,vault,counts:()=>({release,writes}),args:{storageDir,vault,sessionId:"fixture"}};
}
test("validation is offline and import is verified and idempotent",async t=>{
 const f=fixture(t);
 assert.equal((await seedSettings({...f.args,vault:undefined})).status,"validated");
 assert.deepEqual(f.counts(),{release:0,writes:0});
 assert.deepEqual(await seedSettings({...f.args,apply:true}),{status:"imported",revision:1});
 assert.deepEqual(await seedSettings({...f.args,apply:true}),{status:"already_imported",revision:1});
 assert.deepEqual(f.counts(),{release:2,writes:1});
 fs.writeFileSync(path.join(f.storageDir,"groups.json"),'{"test":{"prefix":"!"}}');
 await assert.rejects(seedSettings({...f.args,apply:true}),{code:"SETTINGS_DESTINATION_EXISTS"});
 assert.deepEqual(f.counts(),{release:3,writes:1});
});
test("bad data and invalid session names fail before remote writes",async t=>{
 const f=fixture(t);
 await assert.rejects(seedSettings({...f.args,sessionId:"../other",apply:true}),{code:"SETTINGS_SESSION_INVALID"});
 fs.writeFileSync(path.join(f.storageDir,"users.json"),"[]");
 await assert.rejects(seedSettings({...f.args,apply:true}));
 assert.deepEqual(f.counts(),{release:0,writes:0});
});

const {syncUsers}=require("../scripts/sync-render-users");
const {readSnapshot,FILES}=require("../src/core/settingsVaultRuntime");
function syncFixture(t){
 const storageDir=fs.mkdtempSync(path.join(os.tmpdir(),"settings-sync-"));
 t.after(()=>fs.rmSync(storageDir,{recursive:true,force:true}));
 for(const n of FILES)fs.writeFileSync(path.join(storageDir,n),"{}");
 const ns="settings:fixture",old=readSnapshot(storageDir),rows=new Map([[ns,{revision:1,bytes:old}]]);
 let writes=0,leases=0,releases=0;
 const read=async key=>rows.get(key)||null;
 const write=async(key,bytes,rev)=>{
   assert.equal(rows.get(key)?.revision||0,rev);
   writes++;rows.set(key,{revision:rev+1,bytes:Buffer.from(bytes)});return rev+1;
 };
 const vault={read,write,async acquire(key){assert.equal(key,ns);leases++;return {read,write,async renew(){return true;},async release(){releases++;}};}};
 const change=(name,value)=>fs.writeFileSync(path.join(storageDir,name),JSON.stringify(value));
 change("users.json",{fixture:{count:2}});
 return {args:{storageDir,sessionId:"fixture",vault},change,rows,ns,old,counts:()=>({writes,leases,releases})};
}
test("users reconciliation previews without writes, preserves backup and verifies new revision",async t=>{
 const f=syncFixture(t),p=await syncUsers(f.args);
 assert.deepEqual(p.changed,["users.json"]);
 assert.deepEqual(f.counts(),{writes:0,leases:0,releases:0});
 const result=await syncUsers({...f.args,apply:true,expectedRemote:p.remoteHash,expectedSource:p.sourceHash});
 assert.equal(result.status,"synced");assert.equal(result.revision,2);assert.equal(result.sourceUnchanged,true);
 assert.equal(result.sha256,p.sourceHash);
 assert.ok(f.rows.get(f.ns+":backup:1:"+p.remoteHash).bytes.equals(f.old));
 assert.deepEqual((await syncUsers(f.args)).changed,[]);
 assert.deepEqual(f.counts(),{writes:2,leases:1,releases:1});
});
test("users reconciliation refuses changed source or non-user differences",async t=>{
 const f=syncFixture(t),p=await syncUsers(f.args);
 f.change("groups.json",{fixture:true});
 await assert.rejects(syncUsers({...f.args,apply:true,expectedRemote:p.remoteHash,expectedSource:p.sourceHash}),{code:"SETTINGS_HASH_CHANGED"});
 const p2=await syncUsers(f.args);
 await assert.rejects(syncUsers({...f.args,apply:true,expectedRemote:p2.remoteHash,expectedSource:p2.sourceHash}),{code:"SETTINGS_OTHER_FILES_CHANGED"});
 assert.equal(f.counts().writes,0);
});
test("users reconciliation refuses stale remote preview",async t=>{
 const f=syncFixture(t),p=await syncUsers(f.args);
 f.rows.set(f.ns,{revision:2,bytes:Buffer.from(JSON.stringify({version:2,files:Object.fromEntries(FILES.map(n=>[n,n==="users.json"?{newer:true}:{}]))}))});
 await assert.rejects(syncUsers({...f.args,apply:true,expectedRemote:p.remoteHash,expectedSource:p.sourceHash}),{code:"SETTINGS_HASH_CHANGED"});
 assert.equal(f.counts().writes,0);
});
