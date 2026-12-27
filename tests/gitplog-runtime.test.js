"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validateRuntime,assertMayConnect}=require("../src/utils/gitplogRuntime");
const official=()=>{},gitplog=()=>{};
const verify=f=>f===gitplog,verifyOfficial=f=>f===official;
const local={RUNNER_SDK:"gitplog",RUNNER_AUTH_STORE:"local",RUNNER_GITPLOG_PILOT_SESSION:"gitplog-candidate"};
const check=(factory=gitplog,env=local,sessionId="gitplog-candidate")=>validateRuntime({factory,env,sessionId,verify,verifyOfficial});
test("default remains official SDK",()=>{
 const r=check(official,{},"main");
 assert.deepEqual(r,{provider:"baileys",authPath:"src/sessions/main",offlineOnly:false});
 assert.doesNotThrow(()=>assertMayConnect(r));
});
test("candidate requires explicit SDK identity and session",()=>{
 assert.throws(()=>check(gitplog,{}),/GITPLOG_EXPLICIT_MODE_REQUIRED/);
 assert.throws(()=>check(official),/GITPLOG_IDENTITY_UNVERIFIED/);
 assert.throws(()=>check(gitplog,local,"main"),/GITPLOG_SESSION_MISMATCH/);
 assert.throws(()=>check(official,{RUNNER_GITPLOG_TABLE_PILOT:"true"}),/GITPLOG_SDK_REQUIRED/);
});
test("candidate refuses remote auth or old poll pilots",()=>{
 for(const env of [{...local,RUNNER_AUTH_STORE:"supabase"},{...local,RUNNER_VAULT_SESSION_ID:"main"},{...local,BOT_DEV_POLL_ACCEPTANCE:"true"},{...local,BOT_DEV_POLL_NATIVE_BASELINE:"true"}])assert.throws(()=>check(gitplog,env),/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/);
});
test("candidate namespace is isolated and live socket is prohibited in this stage",()=>{
 const r=check();
 assert.equal(r.authPath,"src/sessions/gitplog-candidate");
 assert.equal(r.provider,"gitplog");
 assert.throws(()=>assertMayConnect(r),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
});

test("official boot and invalid candidate configuration never invoke candidate verifier",()=>{
 let calls=0;
 const validate=(factory,env,sessionId)=>validateRuntime({factory,env,sessionId,verifyOfficial,verify(){calls++;throw Error("candidate must not load");}});
 assert.equal(validate(official,{},"main").provider,"baileys");
 assert.throws(()=>validate(()=>{},{},"main"),/GITPLOG_EXPLICIT_MODE_REQUIRED/);
 assert.throws(()=>validate(gitplog,{...local,RUNNER_AUTH_STORE:"supabase"},"gitplog-candidate"),/GITPLOG_ISOLATED_LOCAL_AUTH_REQUIRED/);
 assert.throws(()=>validate(gitplog,local,"main"),/GITPLOG_SESSION_MISMATCH/);
 assert.throws(()=>validate(official,{},"../main"),/RUNNER_SESSION_INVALID/);
 assert.equal(calls,0);
});
