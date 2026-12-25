"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {assertSafeEnvironment}=require("./server.cjs");
test("ordinary service environment",()=>assert.doesNotThrow(()=>assertSafeEnvironment({PORT:"8080",RAILWAY_ENVIRONMENT:"homologation"})));
for(const key of ["DATABASE_URL","SUPABASE_URL","SESSION_VAULT_KEY","RUNNER_AUTH_STORE","GITPLOG_BOT_PHONE","WHATSAPP_SESSION"]){
 test("reject "+key,()=>assert.throws(()=>assertSafeEnvironment({[key]:"synthetic"}),/PRIVATE_ENVIRONMENT_REFUSED/));
}
