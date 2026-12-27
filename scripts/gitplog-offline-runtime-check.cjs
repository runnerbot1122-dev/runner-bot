"use strict";
// Isolated offline profile, with real pinned SDK. No socket or auth operation.
const assert=require("node:assert/strict");
const {loader}=require("../src/utils/gitplogSdkProfile");
const {assertMayConnect,validateRuntime}=require("../src/utils/gitplogRuntime");
const env={RUNNER_SDK:"gitplog",RUNNER_AUTH_STORE:"local",RUNNER_GITPLOG_PILOT_SESSION:"gitplog-candidate"};
const {runtime:r,sdk,factory}=loader.load({sessionId:"gitplog-candidate",env,purpose:"offline"});
assert.equal(sdk,require("gitplog"));
assert.equal(r.provider,"gitplog");
assert.equal(r.authPath,"src/sessions/gitplog-candidate");
assert.throws(()=>assertMayConnect(r),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
assert.throws(()=>loader.load({sessionId:"gitplog-candidate",env,purpose:"live"}),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
assert.throws(()=>validateRuntime({factory,sessionId:"main",env:{}}),/GITPLOG_EXPLICIT_MODE_REQUIRED/);
console.log("EXACT_GITPLOG_FACTORY_VERIFIED");
console.log("ISOLATED_AUTH_NAMESPACE_VERIFIED");
console.log("EXPLICIT_SDK_PROFILE_LOADED");
console.log("LIVE_CONNECTION_BLOCKED");
