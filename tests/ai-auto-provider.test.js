"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const {createProviderHealth}=require("../src/utils/aiProviderHealth");
test("automatic routing prefers proven connectivity and expires probe hints",()=>{
 let t=0;const health=createProviderHealth({now:()=>t}),chain=["openrouter","gemini","groq"];
 health.recordProbe("gemini",{code:"invalid_request"});health.recordProbe("groq",null);
 assert.deepEqual(health.automatic(chain),["groq","openrouter","gemini"]);
 health.failure("groq",{code:"timeout"});assert.deepEqual(health.automatic(chain),["openrouter","gemini","groq"]);
 t=300001;assert.deepEqual(health.automatic(chain),chain);
});
test("auto uses configured text providers and skips unconfigured ones",async()=>{
 const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiProviders.js"),"utf8"),module={exports:{}},calls=[];
 const health=createProviderHealth();
 vm.runInNewContext(source,{module,AbortSignal,process:{env:{OPENROUTER_API_KEY:"fixture",GEMINI_API_KEY:"fixture"}},console:{warn(){}},require:name=>name==="axios"?async cfg=>{calls.push(cfg.url);return {data:{choices:[{message:{content:"ok"},finish_reason:"stop"}]}};}:name==="./aiProviderHealth"?{health}:name==="./aiProviderErrorReason"?{providerReason:()=>null}:require(path.join(__dirname,"../src/utils",name))});
 const result=await module.exports.askWithFallback("auto",[{role:"user",content:"fixture"}]);
 assert.equal(result.provider,"openrouter");assert.equal(calls.length,1);assert.match(calls[0],/openrouter\.ai/);
});
