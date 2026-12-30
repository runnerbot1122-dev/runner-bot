"use strict";
// In-process health hints for text generation only. No payloads, credentials,
// media or user identifiers are retained. A hint changes order, not eligibility.
const COOLDOWN=Object.freeze({rate_limit:30000,timeout:15000,upstream_error:10000});
const KNOWN=new Set(["gemini","groq","claude","openrouter","nvidia"]);
function createProviderHealth({now=Date.now}={}){
 const entries=new Map();
 const probes=new Map();
 function failure(provider,error){
  let duration=Object.hasOwn(COOLDOWN,error?.code)?COOLDOWN[error.code]:0;
  if(!KNOWN.has(provider)||!duration)return;
  // A provider can advertise a longer rate-limit window. Bound the advisory
  // hint, preserve every eligible provider, and never shorten a live hint.
  const seconds=error?.retryAfterSeconds;
  if(error.code==="rate_limit"&&typeof seconds==="number"&&Number.isFinite(seconds)&&seconds>0)
   duration=Math.max(duration,Math.min(120000,Math.ceil(seconds*1000)));
  entries.set(provider,Math.max(entries.get(provider)||0,now()+duration));
 }
 function success(provider){entries.delete(provider);}
 // Only explicit synthetic connectivity probes may demote a provider for a
 // generic 400. A request-specific error is not evidence of bad connectivity.
 function recordProbe(provider,error){
  if(!KNOWN.has(provider))return;
  probes.set(provider,{ok:!error,until:now()+300000});
  if(!error)success(provider);else failure(provider,error);
 }
 function automatic(chain){
  const at=now();
  const healthy=[],unknown=[],failed=[];
  for(const p of order(chain)){
   const probe=probes.get(p);
   if(!probe||probe.until<=at){probes.delete(p);unknown.push(p);}
   else (probe.ok?healthy:failed).push(p);
  }
  // Current transient hints take precedence over a past successful probe.
  const cooling=new Set(cooldowns());
  const list=[...healthy,...unknown,...failed];
  return [...list.filter(p=>!cooling.has(p)),...list.filter(p=>cooling.has(p))];
 }
 function order(chain){
  const at=now(),ready=[],cooling=[];
  for(const provider of chain){
   const until=entries.get(provider);
   if(until!==undefined&&until>at)cooling.push(provider);
   else {entries.delete(provider);ready.push(provider);}
  }
  // All providers remain eligible, even when every hint is active.
  return [...ready,...cooling];
 }
 // Report only a bounded advisory snapshot; absence of a hint is not
 // evidence of a healthy provider or a successful network request.
 function cooldowns(){
  const at=now();
  return [...KNOWN].filter(name=>(entries.get(name)||0)>at);
 }
 return {failure,success,order,cooldowns,recordProbe,automatic};
}
const health=createProviderHealth();
module.exports={createProviderHealth,health};
