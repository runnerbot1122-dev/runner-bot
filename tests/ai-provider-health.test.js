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

function latencyFixture({elapsed=[],succeedAt=-1}={}){
 let t=0;const calls=[];
 const health=createProviderHealth({now:()=>t});
 const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiProviders.js"),"utf8");
 const modules={
  axios:async cfg=>{
   const index=calls.length;calls.push(cfg);
   if(index===succeedAt)return {data:{choices:[{message:{content:"ok"},finish_reason:"stop"}]}};
   t+=elapsed[index]??cfg.timeout;
   throw Object.assign(Error("fixture"),{code:"ECONNABORTED"});
  },
  "./aiProviderErrorReason":{providerReason:()=>null},
  "./aiResponseRecovery":require("../src/utils/aiResponseRecovery"),
  "./aiProviderHealth":{health}
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,AbortSignal,performance:{now:()=>t},process:{env:{GEMINI_API_KEY:"fixture",OPENROUTER_API_KEY:"fixture",NVIDIA_API_KEY:"fixture"}},console:{warn:()=>{}},require:name=>{if(!Object.hasOwn(modules,name))throw Error(name);return modules[name];}});
 return {calls,ask:profile=>module.exports.askWithFallback("gemini",[{role:"user",content:"fixture"}],["openrouter","nvidia"],{profile})};
}
test("text fallback shares 45 second deadline and reserves time for final provider",async()=>{
 const f=latencyFixture();
 await assert.rejects(f.ask("text"),error=>error.code==="timeout"&&error.attempts.length===3);
 assert.deepEqual(f.calls.map(c=>c.timeout),[20000,15000,10000]);
 assert.ok(f.calls.every(c=>c.signal instanceof AbortSignal));
});
test("structured and code generation retain larger budgets",async()=>{
 for(const [profile,expected] of [["structured",[35000,30000,10000]],["code",[45000,45000,15000]]]){
  const f=latencyFixture();
  await assert.rejects(f.ask(profile),{code:"timeout"});
  assert.deepEqual(f.calls.map(c=>c.timeout),expected);
 }
});
test("early failure preserves remaining budget and successful fallback stops the chain",async()=>{
 const f=latencyFixture({elapsed:[2000],succeedAt:1});
 assert.equal((await f.ask("text")).text,"ok");
 assert.deepEqual(f.calls.map(c=>c.timeout),[20000,20000]);
});
test("exhausted shared deadline prevents another request",async()=>{
 const f=latencyFixture({elapsed:[45000]});
 await assert.rejects(f.ask("text"),{code:"timeout"});
 assert.equal(f.calls.length,1);
});

test("rate-limit hints honor Retry-After within the bounded advisory window",()=>{
 let t=0;const health=createProviderHealth({now:()=>t});
 health.failure("gemini",{code:"rate_limit",retryAfterSeconds:90});
 t=31000;health.failure("gemini",{code:"timeout"});
 assert.deepEqual(health.order(chain),["openrouter","nvidia","gemini"]);
 t=89999;assert.deepEqual(health.order(chain),["openrouter","nvidia","gemini"]);
 t=90000;assert.deepEqual(health.order(chain),chain);
 health.failure("gemini",{code:"rate_limit",retryAfterSeconds:3600});
 t+=119999;assert.deepEqual(health.order(chain),["openrouter","nvidia","gemini"]);
 t+=1;assert.deepEqual(health.order(chain),chain);
});
test("invalid Retry-After hints retain default cooldown and success restores preference",()=>{
 let t=0;
 for(const retryAfterSeconds of [NaN,Infinity,-1,"90",undefined]){
  const health=createProviderHealth({now:()=>t});
  health.failure("gemini",{code:"rate_limit",retryAfterSeconds});
  assert.deepEqual(health.order(chain),["openrouter","nvidia","gemini"]);
  t+=30000;assert.deepEqual(health.order(chain),chain);
 }
 const health=createProviderHealth({now:()=>t});
 health.failure("gemini",{code:"rate_limit",retryAfterSeconds:100});
 assert.deepEqual(health.order(["gemini"]),["gemini"]);
 health.success("gemini");assert.deepEqual(health.order(chain),chain);
});

test("ordinary text rejects explicit truncation and oversize instead of silently clipping",()=>{
 const {completeText}=require("../src/utils/aiProviders");
 for(const [provider,reason] of [["gemini","MAX_TOKENS"],["groq","length"],["openrouter","length"],["nvidia","length"],["claude","max_tokens"]]){
  assert.throws(()=>completeText("Resposta interrompida",provider,reason),error=>error.code==="incomplete_response"&&error.finishLimited===true);
 }
 assert.throws(()=>completeText("a".repeat(4001),"gemini","STOP"),{code:"output_limit"});
 assert.equal(completeText("a".repeat(4000),"gemini","STOP").length,4000);
 assert.equal(completeText("  resposta completa  ","openrouter","stop"),"resposta completa");
 assert.equal(completeText("compatível","openrouter",undefined),"compatível");
});
test("truncated provider response is replaced before delivery by a complete fallback",async()=>{
 const calls=[],health=createProviderHealth();
 const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiProviders.js"),"utf8");
 const modules={
  axios:async cfg=>{
   const provider=cfg.url.includes("googleapis.com")?"gemini":cfg.url.includes("openrouter.ai")?"openrouter":"nvidia";
   calls.push(provider);
   if(provider==="gemini")return {data:{candidates:[{content:{parts:[{text:"Resposta cortada"}]},finishReason:"MAX_TOKENS"}]}};
   if(provider==="openrouter")return {data:{choices:[{message:{content:"a".repeat(4001)},finish_reason:"stop"}]}};
   return {data:{choices:[{message:{content:"Resposta completa."},finish_reason:"stop"}]}};
  },
  "./aiProviderErrorReason":{providerReason:()=>null},
  "./aiResponseRecovery":require("../src/utils/aiResponseRecovery"),
  "./aiProviderHealth":{health}
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,process:{env:{GEMINI_API_KEY:"fixture",OPENROUTER_API_KEY:"fixture",NVIDIA_API_KEY:"fixture"}},console:{warn:()=>{}},require:name=>{if(!Object.hasOwn(modules,name))throw Error(name);return modules[name];}});
 const result=await module.exports.askWithFallback("gemini",[{role:"user",content:"fixture"}],["openrouter","nvidia"]);
 assert.equal(result.provider,"nvidia");assert.equal(result.text,"Resposta completa.");
 assert.deepEqual(calls,["gemini","openrouter","nvidia"]);
 assert.deepEqual(health.cooldowns(),[]);
});

function conciseFixture({elapsed=1000,finish="MAX_TOKENS",recover=true}={}){
 let t=0;const calls=[],health=createProviderHealth({now:()=>t});
 const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiProviders.js"),"utf8");
 const modules={
  axios:async cfg=>{
   calls.push(cfg);t+=elapsed;
   const gemini=cfg.url.includes("googleapis.com");
   if(gemini)return {data:{candidates:[{content:{parts:[{text:calls.length>2&&recover?"Resposta concisa.":"Texto incompleto"}]},finishReason:calls.length>2&&recover?"STOP":finish}]}};
   throw {response:{status:503,data:{error:{message:"fixture"}}}};
  },
  "./aiProviderErrorReason":{providerReason:()=>null},
  "./aiResponseRecovery":require("../src/utils/aiResponseRecovery"),
  "./aiProviderHealth":{health}
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,performance:{now:()=>t},process:{env:{GEMINI_API_KEY:"fixture",OPENROUTER_API_KEY:"fixture"}},console:{warn:()=>{}},require:name=>{if(!Object.hasOwn(modules,name))throw Error(name);return modules[name];}});
 const messages=[{role:"system",content:"Instrução original."},{role:"user",content:"Pedido original."}];
 return {calls,messages,ask:profile=>module.exports.askWithFallback("gemini",messages,["openrouter"],{profile})};
}
test("one concise generation repair preserves original request and never exceeds the existing deadline",async()=>{
 const f=conciseFixture();
 const result=await f.ask("text");
 assert.equal(result.text,"Resposta concisa.");assert.equal(f.calls.length,3);
 assert.match(f.calls[2].data.systemInstruction.parts[0].text,/Instrução original.*\nProduza uma resposta completa/s);
 assert.equal(f.calls[2].data.contents[0].parts[0].text,"Pedido original.");
 assert.equal(f.messages[0].content,"Instrução original.");
 assert.ok(f.calls[2].timeout<=20000);
});
test("concise repair is not repeated or used for structured responses or exhausted deadlines",async()=>{
 const failed=conciseFixture({recover:false});await assert.rejects(failed.ask("text"),{code:"incomplete_response"});assert.equal(failed.calls.length,3);
 const structured=conciseFixture();await assert.rejects(structured.ask("structured"),{code:"upstream_error"});assert.equal(structured.calls.length,2);
 const exhausted=conciseFixture({elapsed:21000});await assert.rejects(exhausted.ask("text"),{code:"upstream_error"});assert.equal(exhausted.calls.length,2);
});

test("Gemini uses header authentication and logs only reviewed upstream reason; OpenRouter length repair gets extra tokens",async()=>{
 const calls=[],logs=[],health=createProviderHealth(),source=fs.readFileSync(path.join(__dirname,"../src/utils/aiProviders.js"),"utf8");
 const modules={
  axios:async cfg=>{
   calls.push(cfg);
   if(cfg.url.includes("googleapis.com"))throw {response:{status:400,data:{error:{status:"INVALID_ARGUMENT",message:"fixture secret message",details:[{reason:"API_KEY_INVALID",metadata:{key:"fixture secret"}}]}}}};
   if(calls.length===2)return {data:{choices:[{message:{content:""},finish_reason:"length"}]}};
   return {data:{choices:[{message:{content:"Resposta completa."},finish_reason:"stop"}]}};
  },
  "./aiProviderErrorReason":require("../src/utils/aiProviderErrorReason"),
  "./aiResponseRecovery":require("../src/utils/aiResponseRecovery"),
  "./aiProviderHealth":{health}
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,process:{env:{GEMINI_API_KEY:"fixture secret",GEMINI_MODEL:"models/gemini-3.5-flash-lite",OPENROUTER_API_KEY:"fixture openrouter"}},console:{warn:x=>logs.push(x)},require:name=>{if(!Object.hasOwn(modules,name))throw Error(name);return modules[name];}});
 const result=await module.exports.askWithFallback("gemini",[{role:"user",content:"Pedido sintético."}],["openrouter","nvidia"]);
 assert.equal(result.text,"Resposta completa.");assert.equal(calls.length,3);
 assert.equal(calls[0].headers["x-goog-api-key"],"fixture secret");
 assert.equal(calls[0].params,undefined);
 assert.match(calls[0].url,/\/models\/gemini-3\.5-flash-lite:generateContent$/);
 assert.equal(calls[0].maxRedirects,0);
 assert.equal(calls[1].data.max_tokens,2048);assert.equal(calls[2].data.max_tokens,4096);
 assert.equal(calls[1].data.reasoning,undefined);
 assert.equal(calls[2].data.reasoning.effort,"low");assert.equal(calls[2].data.reasoning.exclude,true);
 assert.match(logs.join("\n"),/"status":400,"reason":"API_KEY_INVALID"/);
 assert.match(logs.join("\n"),/"finishLimited":true/);
 assert.doesNotMatch(logs.join("\n"),/fixture secret|fixture openrouter|Pedido sintético/);
});
