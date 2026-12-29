"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {apiConfiguration,apiRequest,apiError}=require("../src/utils/runnerApi");
test("existing media API defaults remain unauthenticated and explicit HTTPS authentication is opt-in",()=>{
 const legacy=apiConfiguration({});
 assert.deepEqual(legacy.headers,{Accept:"application/json"});
 const env={RUNNER_API_URL:"https://media.example.invalid/",RUNNER_API_AUTH_MODE:"bearer",RUNNER_API_KEY:"fixture-secret"};
 assert.deepEqual(apiConfiguration(env),{baseUrl:"https://media.example.invalid",headers:{Accept:"application/json",Authorization:"Bearer fixture-secret"}});
 assert.deepEqual(apiConfiguration({...env,RUNNER_API_AUTH_MODE:"x-api-key"}).headers,{Accept:"application/json","x-api-key":"fixture-secret"});
 for(const invalid of [{...env,RUNNER_API_URL:"http://media.example.invalid"},{...env,RUNNER_API_AUTH_MODE:""},{...env,RUNNER_API_KEY:""},{...env,RUNNER_API_KEY:"bad\r\nkey"},{...env,RUNNER_API_URL:"https://user:pass@media.example.invalid"}]){
  assert.throws(()=>apiConfiguration(invalid),{code:"PLAY_API_CONFIG_INVALID"});
 }
});
test("authenticated API requests are scoped to the configured endpoint and reject redirects",async()=>{
 const env={RUNNER_API_URL:"https://media.example.invalid",RUNNER_API_AUTH_MODE:"x-api-key",RUNNER_API_KEY:"fixture-secret"};
 await apiRequest("/api/search/yt?q=","fixture",env,async(url,options)=>{
  assert.equal(url,"https://media.example.invalid/api/search/yt?q=fixture");
  assert.equal(options.headers["x-api-key"],"fixture-secret");assert.equal(options.redirect,"error");assert.ok(options.signal);
  return {ok:true};
 });
});
test("401 classification records only an allowlisted challenge scheme and HTTP status",()=>{
 const err=apiError(new Response("private-fixture",{status:401,headers:{"www-authenticate":'Bearer realm="private-fixture"'}}),"search");
 assert.equal(err.code,"PLAY_API_UNAUTHORIZED");assert.equal(err.status,401);assert.equal(err.authScheme,"bearer");
 assert.doesNotMatch(err.message+JSON.stringify(err),/private-fixture/);
 assert.equal(apiError(new Response(null,{status:401,headers:{"www-authenticate":"unknown-private-fixture"}}),"search").authScheme,undefined);
});

test("confirmed apitoken middleware receives one encoded query token on the HTTPS API origin only",async()=>{
 const env={RUNNER_API_URL:"https://media.example.invalid",RUNNER_API_AUTH_MODE:"apitoken",RUNNER_API_KEY:"fixture+&token"};
 for(const [endpoint,value,param] of [["/api/search/yt?q=","test & query","q"],["/api/dl/ytmp3?url=","https://example.invalid/media?a=1&b=2","url"]]){
  await apiRequest(endpoint,encodeURIComponent(value),env,async(url,opts)=>{
   const parsed=new URL(url);
   assert.equal(parsed.origin,"https://media.example.invalid");
   assert.equal(parsed.searchParams.get(param),value);
   assert.deepEqual(parsed.searchParams.getAll("apitoken"),["fixture+&token"]);
   assert.deepEqual(opts.headers,{Accept:"application/json"});
   assert.equal(opts.redirect,"error");return {ok:true};
  });
 }
 assert.throws(()=>apiConfiguration({...env,RUNNER_API_URL:"http://media.example.invalid"}),{code:"PLAY_API_CONFIG_INVALID"});
 await assert.rejects(apiRequest("/api/search/yt?q=","fixture",env,async(url)=>{throw Error(url);}),e=>{
  assert.equal(e.code,"PLAY_API_NETWORK");assert.doesNotMatch(e.stack+JSON.stringify(e),/fixture\+|fixture%2B|apitoken=/);return true;
 });
});
test("search consumes the supplied success and no-result envelopes and durationSeconds",async()=>{
 const {buscarYoutube}=require("../src/utils/runnerApi");
 const env={RUNNER_API_URL:"https://media.example.invalid",RUNNER_API_AUTH_MODE:"apitoken",RUNNER_API_KEY:"fixture"};
 const video={title:"Synthetic",url:"https://www.youtube.com/watch?v=abcdefghijk",duration:"1:05",durationSeconds:65,author:"Fixture"};
 const fetchImpl=async(url)=>{assert.equal(new URL(url).searchParams.get("apitoken"),"fixture");return Response.json({successo:true,data:{total:1,videos:[video]}});};
 const result=await buscarYoutube("fixture",{env,fetchImpl});
 assert.equal(result.length,1);assert.equal(result[0].duration_ms,65000);assert.equal(result[0].artist,"Fixture");
 assert.deepEqual(await buscarYoutube("fixture",{env,fetchImpl:async()=>Response.json({successo:false,mensagem:"Nenhum resultado encontrado para a busca"},{status:404})}),[]);
 await assert.rejects(buscarYoutube("fixture",{env,fetchImpl:async()=>Response.json({ok:false,msg:"Token inválido"},{status:401})}),{code:"PLAY_API_UNAUTHORIZED",status:401});
 await assert.rejects(buscarYoutube("fixture",{env,fetchImpl:async()=>Response.json({ok:false},{status:403})}),{status:403});
});
