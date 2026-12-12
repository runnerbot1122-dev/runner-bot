"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {once}=require("node:events");
const {readMode,readPort,createPreflightServer}=require("../scripts/render-entrypoint");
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
