"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {readSnapshot,restoreSnapshot,openSettingsVault}=require("../src/core/settingsVaultRuntime");
const seed=Buffer.from(JSON.stringify({version:2,files:{"groups.json":{"test":{prefix:"7"}},"users.json":{"test":{xp:42}},"scheduledTasks.json":{"test":{enabled:true}},"block-rules.json":{users:[],groups:[],groupCommands:{},globalCommands:["fixture"]},"security-groups.json":{groups:{},globalVerified:{},antiPvLevel:1}}}));
function fixture(t,{missing=false}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"runner-settings-"));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let row=missing?null:{revision:1,bytes:seed};
 let active=true,fatal=0;
 const calls=[],timers=new Map();
 const lease={
   assertActive(){if(!active)throw Error("expired");},
   async read(){return row;},
   async write(namespace,bytes,rev){assert.equal(rev,row.revision);calls.push("write");row={revision:rev+1,bytes:Buffer.from(bytes)};return row.revision;},
   async renew(){calls.push("renew");return true;},
   async release(){calls.push("release");return true;}
 };
 return {dir,calls,timers,expire(){active=false;},fatal:()=>fatal,row:()=>row,open:()=>openSettingsVault({namespace:"fixture",storageDir:dir,vault:{acquire:async()=>lease},onFatal:()=>fatal++,setIntervalFn:(fn,ms)=>{timers.set(ms,fn);return ms;},clearIntervalFn:ms=>timers.delete(ms)})};
}
test("restore validates and preserves all five settings databases",t=>{
 const f=fixture(t);
 restoreSnapshot(f.dir,seed);
 assert.deepEqual(JSON.parse(readSnapshot(f.dir)),JSON.parse(seed));
 assert.throws(()=>restoreSnapshot(f.dir,seed),{code:"SETTINGS_TARGET_NOT_EMPTY"});
 assert.throws(()=>restoreSnapshot(f.dir,Buffer.from('{"version":1}')),{code:"SETTINGS_FORMAT"});
});
test("settings runtime restores before boot, skips identical state, and saves updates",async t=>{
 const f=fixture(t),a=await f.open();
 assert.equal(await a.flush(),false);
 fs.writeFileSync(path.join(f.dir,"groups.json"),'{"test":{"prefix":"!"}}');
 assert.equal(await a.flush(),true);
 assert.equal(await a.flush(),false);
 assert.equal(JSON.parse(f.row().bytes).files["groups.json"].test.prefix,"!");
 fs.writeFileSync(path.join(f.dir,"users.json"),'{"test":{"xp":44}}');
 await a.close();
 assert.deepEqual(f.calls,["write","write","release"]);
 assert.equal(JSON.parse(f.row().bytes).files["users.json"].test.xp,44);
 assert.equal(f.timers.size,0);
});
test("missing remote snapshot blocks boot without generating empty settings",async t=>{
 const f=fixture(t,{missing:true});
 await assert.rejects(f.open(),{code:"SETTINGS_SNAPSHOT_MISSING"});
 assert.deepEqual(fs.readdirSync(f.dir),[]);
 assert.deepEqual(f.calls,["release"]);
});
test("expiry or malformed settings triggers fatal shutdown instead of overwriting remote state",async t=>{
 const f=fixture(t),a=await f.open();
 fs.writeFileSync(path.join(f.dir,"groups.json"),"corrupt");
 await assert.rejects(a.flush());
 assert.equal(f.fatal(),1);
 assert.equal(f.row().revision,1);
 assert.equal(f.timers.size,0);
});
test("symlinked database file is rejected",t=>{
 const f=fixture(t);
 restoreSnapshot(f.dir,seed);
 fs.unlinkSync(path.join(f.dir,"groups.json"));
 fs.symlinkSync(path.join(f.dir,"users.json"),path.join(f.dir,"groups.json"));
 assert.throws(()=>readSnapshot(f.dir),{code:"SETTINGS_FILE_INVALID"});
});

test("concurrent close calls share completion and late flush cannot interrupt shutdown",async t=>{
 const f=fixture(t),a=await f.open();
 fs.writeFileSync(path.join(f.dir,"users.json"),'{"test":{"xp":45}}');
 const first=a.close(),second=a.close();
 assert.equal(first,second);
 await assert.rejects(a.flush(),{code:"SETTINGS_STOPPED"});
 await Promise.all([first,second]);
 assert.deepEqual(f.calls,["write","release"]);
 assert.equal(f.fatal(),0);
 assert.equal(JSON.parse(f.row().bytes).files["users.json"].test.xp,45);
});

test("additional security settings survive updates and restoration",async t=>{
 const f=fixture(t),a=await f.open();
 fs.writeFileSync(path.join(f.dir,"block-rules.json"),JSON.stringify({users:[],groups:[],groupCommands:{},globalCommands:["fixture","sample"]}));
 fs.writeFileSync(path.join(f.dir,"security-groups.json"),JSON.stringify({groups:{},globalVerified:{},antiPvLevel:2}));
 await a.close();
 const saved=JSON.parse(f.row().bytes);
 assert.equal(saved.version,2);
 assert.deepEqual(saved.files["block-rules.json"].globalCommands,["fixture","sample"]);
 assert.equal(saved.files["security-groups.json"].antiPvLevel,2);
 const restored=fs.mkdtempSync(path.join(os.tmpdir(),"runner-restore-"));
 t.after(()=>fs.rmSync(restored,{recursive:true,force:true}));
 restoreSnapshot(restored,f.row().bytes);
 assert.deepEqual(JSON.parse(readSnapshot(restored)),saved);
});
test("missing security configuration blocks the snapshot",t=>{
 const f=fixture(t);
 restoreSnapshot(f.dir,seed);
 fs.unlinkSync(path.join(f.dir,"security-groups.json"));
 assert.throws(()=>readSnapshot(f.dir),{code:"ENOENT"});
});

test("configuration storage can be selected independently from local authentication",()=>{
 const {settingsMode}=require("../src/core/settingsStoragePath");
 assert.equal(settingsMode({}),null);
 assert.deepEqual(settingsMode({RUNNER_AUTH_STORE:"local",RUNNER_SETTINGS_STORE:"supabase",RUNNER_VAULT_SESSION_ID:"fixture"}),{id:"fixture",namespace:"settings:fixture"});
 assert.deepEqual(settingsMode({RUNNER_AUTH_STORE:"supabase",RUNNER_VAULT_SESSION_ID:"fixture"}),{id:"fixture",namespace:"settings:fixture"});
 assert.throws(()=>settingsMode({RUNNER_SETTINGS_STORE:"supabase"}),/SETTINGS_SESSION_INVALID/);
 assert.throws(()=>settingsMode({RUNNER_AUTH_STORE:"supabase",RUNNER_SETTINGS_STORE:"local"}),/SETTINGS_REMOTE_REQUIRED/);
});

const {createLifecycle,createShutdown,bootErrorCode}=require("../src/core/processLifecycle");
test("shutdown drains active work, saves final settings and releases lease once",async t=>{
 const f=fixture(t),runtime=await f.open(),lifecycle=createLifecycle();
 let finish,late=0;
 const active=lifecycle.track(async()=>{
   await new Promise(resolve=>{finish=resolve;});
   fs.writeFileSync(path.join(f.dir,"users.json"),'{"test":{"xp":99}}');
 });
 const work=active();
 await Promise.resolve();
 const exits=[],logs=[];
 const shutdown=createShutdown({lifecycle,closeSettings:()=>runtime.close(),exit:code=>exits.push(code),log:s=>logs.push(s)});
 const first=shutdown();
 assert.equal(first,shutdown());
 assert.equal(lifecycle.stopping,true);
 await lifecycle.track(()=>late++)();
 assert.equal(late,0);
 assert.deepEqual(f.calls,[]);
 finish();await work;await first;
 assert.deepEqual(f.calls,["write","release"]);
 assert.equal(JSON.parse(f.row().bytes).files["users.json"].test.xp,99);
 assert.deepEqual(exits,[0]);
 assert.equal(logs.length,1);
});
test("shutdown failure exits nonzero and boot diagnostics omit arbitrary error details",async()=>{
 const exits=[],logs=[],lifecycle=createLifecycle();
 await createShutdown({lifecycle,closeSettings:async()=>{throw Error("fixture private detail");},exit:code=>exits.push(code),log:s=>logs.push(s)})();
 assert.deepEqual(exits,[1]);
 assert.equal(logs.some(s=>s.includes("private detail")),false);
 assert.equal(bootErrorCode({code:"VAULT_LEASE_BUSY"}),"VAULT_LEASE_BUSY");
 assert.equal(bootErrorCode(Error("SETTINGS_SNAPSHOT_MISSING")),"SETTINGS_SNAPSHOT_MISSING");
 assert.equal(bootErrorCode(Error("arbitrary internal detail")),"BOOT_FAILED");
});
