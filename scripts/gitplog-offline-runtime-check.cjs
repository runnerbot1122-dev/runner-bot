"use strict";
// Run inside the network-disabled regression container only.
// No real session, socket, send or registration is created.
const assert=require("node:assert/strict");
const sdk=require("gitplog");
const {exactGitplogFactory}=require("../src/utils/gitplogTablePilot");
const {validateRuntime,assertMayConnect}=require("../src/utils/gitplogRuntime");
const factory=sdk.default||sdk.makeWASocket;
assert.equal(exactGitplogFactory(factory),true);
const r=validateRuntime({factory,sessionId:"gitplog-candidate",env:{
 RUNNER_SDK:"gitplog",RUNNER_AUTH_STORE:"local",RUNNER_GITPLOG_PILOT_SESSION:"gitplog-candidate"
}});
assert.equal(r.provider,"gitplog");
assert.equal(r.authPath,"src/sessions/gitplog-candidate");
assert.throws(()=>assertMayConnect(r),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
assert.throws(()=>validateRuntime({factory,sessionId:"main",env:{}}),/GITPLOG_EXPLICIT_MODE_REQUIRED/);
console.log("EXACT_GITPLOG_FACTORY_VERIFIED");
console.log("ISOLATED_AUTH_NAMESPACE_VERIFIED");
console.log("LIVE_CONNECTION_BLOCKED");
