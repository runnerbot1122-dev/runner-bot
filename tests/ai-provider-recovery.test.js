"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {requestWithRecovery}=require("../src/utils/aiProviderRecovery");
function clock(){
    let t=0;const waits=[],events=[];
    return {waits,events,advance:ms=>{t+=ms;},options:{now:()=>t,sleep:async ms=>{waits.push(ms);t+=ms;},onRetry:event=>events.push(event)}};
}
const config={timeout:45000,data:{fixture:true}};
test("503 followed by 502 then success uses three bounded attempts and unchanged payload",async()=>{
    const c=clock(),calls=[];
    const result=await requestWithRecovery(async(options,provider)=>{
        calls.push(options);assert.equal(provider,"gemini");assert.equal(options.data,config.data);
        if(calls.length<3)throw Object.assign(Error("fixture"),{status:calls.length===1?503:502});
        return "ok";
    },config,"gemini",c.options);
    assert.equal(result,"ok");
    assert.deepEqual(c.waits,[750,1500]);
    assert.deepEqual(c.events,[{status:503,attempt:2},{status:502,attempt:3}]);
    assert.deepEqual(calls.map(c=>c.timeout),[45000,44250,42750]);
});
test("permanent rejection, rate limit and ambiguous network timeout are not retried",async()=>{
    for(const error of [{status:400},{status:401},{status:403},{status:404},{status:429},{code:"timeout"},{code:"ECONNRESET"}]){
        const c=clock();let calls=0;
        await assert.rejects(requestWithRecovery(async()=>{calls++;throw Object.assign(Error("fixture"),error);},config,"gemini",c.options));
        assert.equal(calls,1);assert.deepEqual(c.waits,[]);
    }
});
test("persistent outage stops after three requests; near deadline does not retry",async()=>{
    const c=clock();let calls=0;
    const err=Object.assign(Error("fixture"),{status:503});
    await assert.rejects(requestWithRecovery(async()=>{calls++;throw err;},config,"gemini",c.options),e=>e===err);
    assert.equal(calls,3);
    const d=clock();calls=0;
    await assert.rejects(requestWithRecovery(async()=>{calls++;d.advance(43000);throw err;},config,"gemini",d.options),e=>e===err);
    assert.equal(calls,1);assert.deepEqual(d.waits,[]);
});

test("rate-limit retry is opt-in, bounded, honors explicit Retry-After and only repeats once",async()=>{
    const c=clock();let calls=0;
    const error=Object.assign(Error("fixture"),{status:429,retryAfterSeconds:2});
    const result=await requestWithRecovery(async()=>{if(++calls===1)throw error;return "ok";},config,"gemini",{...c.options,allowRateLimitRetry:true});
    assert.equal(result,"ok");assert.equal(calls,2);assert.deepEqual(c.waits,[2000]);
    for(const seconds of [undefined,0,11,60,1.5]){
        const d=clock();calls=0;
        await assert.rejects(requestWithRecovery(async()=>{calls++;throw Object.assign(Error("fixture"),{status:429,retryAfterSeconds:seconds});},config,"gemini",{...d.options,allowRateLimitRetry:true}));
        assert.equal(calls,1);assert.deepEqual(d.waits,[]);
    }
    const d=clock();calls=0;
    await assert.rejects(requestWithRecovery(async()=>{calls++;throw error;},config,"gemini",{...d.options,allowRateLimitRetry:true}));
    assert.equal(calls,2);assert.deepEqual(d.waits,[2000]);
});
