"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const {createProviderHealth}=require("../src/utils/aiProviderHealth");
const code=(code)=>({code});
const chain=["gemini","openrouter","nvidia"];
test("temporary failures move provider behind healthy alternatives without excluding it",()=>{
 let t=0;const health=createProviderHealth({now:()=>t});
 health.failure("gemini",code("rate_limit"));
 assert.deepEqual(health.order(chain),["openrouter","nvidia","gemini"]);
 t=29999;assert.deepEqual(health.order(chain),["openrouter","nvidia","gemini"]);
 t=30000;assert.deepEqual(health.order(chain),chain);
});
test("different cooldowns expire independently and success clears a hint",()=>{
 let t=0;const health=createProviderHealth({now:()=>t});
 health.failure("gemini",code("timeout"));
 health.failure("openrouter",code("upstream_error"));
 assert.deepEqual(health.order(chain),["nvidia","gemini","openrouter"]);
 t=10000;assert.deepEqual(health.order(chain),["openrouter","nvidia","gemini"]);
 health.success("gemini");assert.deepEqual(health.order(chain),chain);
});
test("all cooling providers remain eligible; no request-specific or permanent failure affects order",()=>{
 const health=createProviderHealth({now:()=>0});
 for(const provider of chain)health.failure(provider,code("rate_limit"));
 assert.deepEqual(health.order(chain),chain);
 assert.deepEqual(health.order(["gemini"]),["gemini"]);
 const fresh=createProviderHealth({now:()=>0});
 for(const error of ["unauthorized","not_configured","model_not_found","invalid_request","output_limit","incomplete_response","empty_response","ai_reply_submission_uncertain","__proto__"])fresh.failure("gemini",code(error));
 fresh.failure("arbitrary",code("timeout"));
 assert.deepEqual(fresh.order([...chain,"arbitrary"]),[...chain,"arbitrary"]);
});
test("text fallback learns from actual transient failure and restores preferred provider on expiry",async()=>{
 let t=0;let geminiHealthy=false;const calls=[];
 const health=createProviderHealth({now:()=>t});
 const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiProviders.js"),"utf8");
 const modules={
  axios:async cfg=>{
   const provider=cfg.url.includes("googleapis.com")?"gemini":"openrouter";
   calls.push(provider);
   if(provider==="gemini"&&!geminiHealthy)throw {response:{status:503,data:{error:{message:"fixture"}}}};
   return {data:provider==="gemini"?{candidates:[{content:{parts:[{text:"Gemini ok"}]},finishReason:"STOP"}]}:{choices:[{message:{content:"Fallback ok"},finish_reason:"stop"}]}};
  },
  "./aiProviderErrorReason":{providerReason:()=>null},
  "./aiResponseRecovery":require("../src/utils/aiResponseRecovery"),
  "./aiProviderHealth":{health}
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,process:{env:{GEMINI_API_KEY:"fixture",OPENROUTER_API_KEY:"fixture"}},console:{warn:()=>{}},require:name=>{if(!Object.hasOwn(modules,name))throw Error(name);return modules[name];}});
 const ask=()=>module.exports.askWithFallback("gemini",[{role:"user",content:"fixture"}],["openrouter"]);
 assert.equal((await ask()).provider,"openrouter");
 assert.equal((await ask()).provider,"openrouter");
 geminiHealthy=true;t=10000;
 assert.equal((await ask()).provider,"gemini");
 assert.deepEqual(calls,["gemini","openrouter","openrouter","gemini"]);
});
