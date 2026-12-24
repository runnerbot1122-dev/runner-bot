"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createClient}=require("../src/utils/runnerMediaClient");
const key="fixture-key-only-".repeat(3);
test("external Railway media service uses HTTPS and disallows arbitrary hosts",async()=>{
 const calls=[];
 const client=createClient({url:"https://media-fixture.up.railway.app",key,fetchImpl:async(url,options)=>{
   calls.push({url,redirect:options.redirect,key:options.headers["x-api-key"]});
   return new Response(JSON.stringify({results:[]}));
 }});
 assert.deepEqual(await client.search("fixture"),[]);
 assert.deepEqual(calls,[{url:"https://media-fixture.up.railway.app/v1/library?q=fixture",redirect:"error",key}]);
 for(const url of ["http://media-fixture.up.railway.app","https://media-fixture.up.railway.app.evil.example","https://media-fixture.up.railway.app:8443","https://example.org"]) assert.throws(()=>createClient({url,key}),{code:"CONFIG"});
});
