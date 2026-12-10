"use strict";
// Retry only explicit transient HTTP rejections of stateless generation requests.
// Never retry delivery, ambiguous timeouts, quota errors, or authentication failures.
const {setTimeout:delay}=require("node:timers/promises");
const TRANSIENT=new Set([500,502,503,504]);
async function requestWithRecovery(request,config,provider,{budgetMs=45000,now=Date.now,sleep=delay,onRetry=()=>{}}={}){
    const deadline=now()+budgetMs;
    const waits=[750,1500];
    for(let attempt=0;;attempt++){
        const remaining=deadline-now();
        if(remaining<=0)throw Object.assign(Error("timeout"),{code:"timeout"});
        try{
            return await request({...config,timeout:Math.min(config.timeout||budgetMs,remaining)},provider);
        }catch(error){
            const status=error?.status??error?.response?.status;
            const wait=waits[attempt];
            if(!TRANSIENT.has(status)||wait===undefined||deadline-now()<wait+3000)throw error;
            onRetry({status,attempt:attempt+2});
            await sleep(wait);
        }
    }
}
module.exports={requestWithRecovery};
