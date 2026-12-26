"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {run,png}=require("../scripts/gerarlink-storage-probe.cjs");
const origin="https://abcdefghijklmnopqrst.supabase.co",uid="11111111-1111-4111-8111-111111111111";
function fixture({badSign=false,failUpload=false,wrongUser=false}={}){
 const calls=[],reports=[];let object="";
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
 const request=async(url,options)=>{
  calls.push({url,method:options.method,headers:options.headers});
  assert.equal(options.redirect,"error");
  if(url.includes("/auth/v1/"))return json({user:{id:wrongUser?"22222222-2222-4222-8222-222222222222":uid},access_token:"fixture.auth.token"});
  if(options.method==="POST"&&url.includes("/storage/v1/object/runner-media-private/")){
   object=url.split("/storage/v1/object/")[1];
   assert.ok(Buffer.from(options.body).equals(png()));
   return json({},failUpload?403:200);
  }
  if(url.includes("/object/public/"))return json({},404);
  if(options.method==="POST"&&url.includes("/object/sign/"))return json({signedURL:badSign?"https://evil.invalid/":"/object/sign/"+object+"?token=fixture.signed.token"});
  if(options.method==="GET"&&url.includes("/object/sign/"))return new Response(png());
  if(options.method==="DELETE")return json([]);
  if(url.includes("/object/authenticated/"))return json({},404);
  throw Error("unexpected");
 };
 return {calls,reports,execute:()=>run({origin,key:"sb_publishable_fixture_only",uid,email:"fixture@example.invalid",password:"fixture-password-only",request,report:x=>reports.push(x)})};
}
test("synthetic private object is verified and deleted without logging credentials",async()=>{
 const x=fixture();await x.execute();
 assert.deepEqual(x.reports,["AUTH_OK","UPLOAD_OK","UNSIGNED_ACCESS_DENIED","SIGNED_URL_OK","SIGNED_DOWNLOAD_BYTES_OK","CLEANUP_OK","RUNNER_STORAGE_PROBE_OK"]);
 assert.equal(x.calls.length,7);
 assert.deepEqual(x.calls.filter(c=>c.url.includes("/object/public/")||c.method==="GET"&&c.url.includes("/object/sign/")).map(c=>c.headers),[{},{}]);
 assert.doesNotMatch(x.reports.join(" "),/fixture|token|password/);
});
test("wrong auth user never uploads",async()=>{
 const x=fixture({wrongUser:true});await assert.rejects(x.execute(),/PROBE_FAILED/);assert.equal(x.calls.length,1);
});
test("wrong signed URL still triggers cleanup",async()=>{
 const x=fixture({badSign:true});await assert.rejects(x.execute(),/PROBE_FAILED/);assert.ok(x.reports.includes("CLEANUP_OK"));
});
test("refused upload reports HTTP status without leaking raw body",async()=>{
 const x=fixture({failUpload:true});await assert.rejects(x.execute(),/PROBE_FAILED/);assert.ok(x.reports.includes("PROBE_FAILED UPLOAD HTTP_403"));
});
