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
