"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRailwaySandboxFactory}=require("../src/utils/aiRailwaySandboxFactory");
const env="11111111-1111-4111-8111-111111111111";
const opts={networkIsolation:"ISOLATED",idleTimeoutMinutes:5,resources:{cpu:2,memoryGB:1}};
function fixture(){
    const calls=[],box={};
    const config={Sandbox:{async create(...args){calls.push(args);return box;}},token:"synthetic-test-token",environmentId:env,checkpoint:"worker-base-v1"};
    return {config,calls,box};
}
test("official factory receives checkpoint and fixed scoped authentication options",async()=>{
    const {config,calls,box}=fixture();
    assert.equal(await createRailwaySandboxFactory(config)({...opts,env:{SECRET:"never"},domains:[{port:80}],token:"override"}),box);
    assert.deepEqual(calls,[["worker-base-v1",{token:config.token,authType:"project-token",environmentId:env,...opts}]]);
});
test("incomplete configuration rejected before provisioning",()=>{
    const {config,calls}=fixture();
    for(const patch of [{token:""},{environmentId:"invalid"},{checkpoint:"../bad"},{Sandbox:null}])assert.throws(()=>createRailwaySandboxFactory({...config,...patch}),/invalid_worker_configuration/);
    assert.equal(calls.length,0);
});
test("unsafe networking or increased resources rejected",async()=>{
    const {config,calls}=fixture();const create=createRailwaySandboxFactory(config);
    for(const patch of [{networkIsolation:"PRIVATE"},{idleTimeoutMinutes:0},{resources:{cpu:8,memoryGB:1}}])await assert.rejects(create({...opts,...patch}),/invalid_worker_configuration/);
    assert.equal(calls.length,0);
});
test("SDK failure is propagated without retrying",async()=>{
    const {config}=fixture();let calls=0;config.Sandbox={async create(){calls++;throw Error("unavailable");}};
    await assert.rejects(createRailwaySandboxFactory(config)(opts),/unavailable/);assert.equal(calls,1);
});
