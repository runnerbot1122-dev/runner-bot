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
