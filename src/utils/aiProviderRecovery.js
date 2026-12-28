"use strict";
// Retry only explicit transient HTTP rejections of stateless generation requests.
// Never retry delivery, ambiguous timeouts or authentication failures.
// Optional rate-limit retry honors a short explicit Retry-After from the server.
const {setTimeout:delay}=require("node:timers/promises");
const TRANSIENT=new Set([500,502,503,504]);
// Only short, unambiguous delta-seconds are accepted. Never derive retries
// from error bodies, arbitrary dates, or permissive numeric coercion.
function parseRetryAfter(raw){
    if(typeof raw!=="string"||!/^(?:[1-9]|10)$/.test(raw.trim()))return null;
    return Number(raw.trim());
}
async function requestWithRecovery(request,config,provider,{budgetMs=45000,now=Date.now,sleep=delay,onRetry=()=>{},allowRateLimitRetry=false}={}){
    const deadline=now()+budgetMs;
    const waits=[750,1500];
    let rateLimitRetried=false;
    for(let attempt=0;;attempt++){
        const remaining=deadline-now();
        if(remaining<=0)throw Object.assign(Error("timeout"),{code:"timeout"});
        try{
            return await request({...config,timeout:Math.min(config.timeout||budgetMs,remaining)},provider);
        }catch(error){
            const status=error?.status??error?.response?.status;
            let wait=waits[attempt];
            if(wait===undefined)throw error;
            if(status===429&&allowRateLimitRetry&&!rateLimitRetried){
                const retryAfter=error?.retryAfterSeconds;
                if(!Number.isSafeInteger(retryAfter)||retryAfter<1||retryAfter>10)throw error;
                wait=retryAfter*1000;
                rateLimitRetried=true;
            }else if(!TRANSIENT.has(status))throw error;
            if(deadline-now()<wait+3000)throw error;
            onRetry({status,attempt:attempt+2});
            await sleep(wait);
        }
    }
}
module.exports={requestWithRecovery,parseRetryAfter};
