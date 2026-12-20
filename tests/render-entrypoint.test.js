"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {once}=require("node:events");
const {readMode,readPort,createPreflightServer,verifySettings}=require("../scripts/render-entrypoint");
test("Render defaults to isolated diagnostics and requires remote storage for live mode",()=>{
 assert.equal(readMode({}),"preflight");
 assert.throws(()=>readMode({RUNNER_RENDER_MODE:"live"}),/RENDER_REMOTE_AUTH_REQUIRED/);
 assert.equal(readMode({RUNNER_RENDER_MODE:"live",RUNNER_AUTH_STORE:"supabase"}),"live");
 assert.throws(()=>readMode({RUNNER_RENDER_MODE:"unknown"}),/RENDER_MODE_INVALID/);
 assert.equal(readPort({}),10000);
 assert.equal(readPort({PORT:"12345"}),12345);
 assert.throws(()=>readPort({PORT:"70000"}),/RENDER_PORT_INVALID/);
});
test("preflight reports health without claiming WhatsApp readiness or allowing pairing",async t=>{
 const server=createPreflightServer();
 t.after(()=>{server.closeAllConnections();server.close();});
 server.listen(0,"127.0.0.1");
 await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port;
 const live=await fetch(base+"/api/health");
 assert.equal(live.status,200);
 assert.deepEqual(await live.json(),{status:"ok",mode:"preflight"});
 assert.equal((await fetch(base+"/api/ready")).status,503);
 assert.equal((await fetch(base+"/api/pair",{method:"POST"})).status,404);
 assert.equal((await fetch(base+"/api/health",{method:"POST"})).status,405);
});

test("preflight verifies actual restoration without remote writes",async t=>{
 const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
 const {FILES,readSnapshot,restoreSnapshot}=require("../src/core/settingsVaultRuntime");
 const storageDir=await fs.mkdtemp(path.join(os.tmpdir(),"preflight-test-"));
 t.after(()=>fs.rm(storageDir,{recursive:true,force:true}));
 const bytes=Buffer.from(JSON.stringify({version:2,files:Object.fromEntries(FILES.map(name=>[name,{fixture:true}]))}));
 const vault={async read(namespace){assert.equal(namespace,"settings:fixture");return {revision:1,bytes};}};
 assert.deepEqual(await verifySettings({vault,namespace:"settings:fixture",storageDir,readSnapshot,restoreSnapshot}),{revision:1});
 assert.equal((await fs.readdir(storageDir)).length,5);
});
test("preflight refuses missing or mismatched restored configuration",async()=>{
 const options={namespace:"settings:fixture",storageDir:"unused",restoreSnapshot(){},readSnapshot:()=>Buffer.from("different")};
 await assert.rejects(verifySettings({...options,vault:{read:async()=>null}}),/SETTINGS_SNAPSHOT_MISSING/);
 await assert.rejects(verifySettings({...options,vault:{read:async()=>({revision:1,bytes:Buffer.from("fixture")})}}),/SETTINGS_VERIFICATION_FAILED/);
});

test("persistent host local mode requires explicit host selection and remote configuration store",()=>{
 const env={RUNNER_RENDER_MODE:"live",RUNNER_HOST:"latamhost",RUNNER_AUTH_STORE:"local",RUNNER_SETTINGS_STORE:"supabase",RUNNER_VAULT_SESSION_ID:"fixture"};
 assert.equal(readMode(env),"live");
 assert.throws(()=>readMode({...env,RUNNER_HOST:"render"}),/RENDER_REMOTE_AUTH_REQUIRED/);
 assert.throws(()=>readMode({...env,RUNNER_SETTINGS_STORE:"local"}),/RENDER_REMOTE_AUTH_REQUIRED/);
 assert.throws(()=>readMode({...env,RUNNER_VAULT_SESSION_ID:""}),/SETTINGS_SESSION_INVALID/);
});

test("persistent host health distinguishes process liveness and WhatsApp readiness without pairing API",async t=>{
 const {createHostHealthServer}=require("../scripts/render-entrypoint");
 let ready=false,throws=false;
 const server=createHostHealthServer({mode:"live",isReady:()=>{if(throws)throw Error("private");return ready;}});
 t.after(()=>{server.closeAllConnections();server.close();});
 server.listen(0,"127.0.0.1");
 await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port;
 assert.deepEqual(await (await fetch(base+"/api/health")).json(),{status:"ok",mode:"live"});
 assert.equal((await fetch(base+"/api/ready")).status,503);
 ready=true;
 assert.equal((await fetch(base+"/api/ready")).status,200);
 assert.equal((await fetch(base+"/api/ready",{method:"HEAD"})).status,200);
 assert.equal((await fetch(base+"/api/pair",{method:"POST"})).status,404);
 assert.equal((await fetch(base+"/api/stats")).status,404);
 assert.equal((await fetch(base+"/api/ready",{method:"POST"})).status,405);
 throws=true;
 assert.deepEqual(await (await fetch(base+"/api/ready")).json(),{status:"not_ready",mode:"live"});
});
