"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {configuredWorkerAsync}=require("../src/utils/aiWorkerClient");
const env={BOT_DEV_WORKER_PROVIDER:"railway-sandbox",BOT_DEV_SANDBOX_PROJECT_TOKEN:"synthetic",BOT_DEV_SANDBOX_ENVIRONMENT_ID:"11111111-1111-4111-8111-111111111111",BOT_DEV_SANDBOX_CHECKPOINT:"worker-base-v1"};
function fixture(){
    let loads=0,creates=0;
    return {get loads(){return loads;},get creates(){return creates;},options:{nodeMajor:24,loadSDK:async()=>{loads++;return {Sandbox:{create:async()=>{creates++;throw Error("unexpected provisioning");}}};}}};
}
test("default configuration preserves disabled state without importing SDK",async()=>{const f=fixture();assert.equal(await configuredWorkerAsync({},f.options),undefined);assert.equal(f.loads,0);});
test("valid configuration loads SDK but does not provision",async()=>{const f=fixture();assert.equal(typeof await configuredWorkerAsync(env,f.options),"function");assert.equal(f.loads,1);assert.equal(f.creates,0);});
test("invalid or conflicting configuration is rejected before SDK load",async()=>{const f=fixture();for(const changes of [{BOT_DEV_WORKER_PROVIDER:"unknown"},{BOT_DEV_WORKER_KEY:"conflict"},{BOT_DEV_SANDBOX_PROJECT_TOKEN:""},{BOT_DEV_SANDBOX_ENVIRONMENT_ID:"invalid"},{BOT_DEV_SANDBOX_CHECKPOINT:"../bad"}])await assert.rejects(configuredWorkerAsync({...env,...changes},f.options),/invalid_worker_configuration/);await assert.rejects(configuredWorkerAsync(env,{...f.options,nodeMajor:20}),/invalid_worker_configuration/);assert.equal(f.loads,0);});
test("missing SDK fails closed without fallback",async()=>{await assert.rejects(configuredWorkerAsync(env,{nodeMajor:24,loadSDK:async()=>{throw Error("missing SDK");}}),/missing SDK/);});
test("invalid SDK export fails closed",async()=>{await assert.rejects(configuredWorkerAsync(env,{nodeMajor:24,loadSDK:async()=>({})}),/invalid_worker_configuration/);});
