"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createSignedMediaRuntime}=require("../src/utils/signedMediaRuntime");
const user="11111111-1111-4111-8111-111111111111";
const env={RUNNER_MEDIA_LINK_PROVIDER:"supabase",RUNNER_MEDIA_STORAGE_URL:"https://abcdefghijklmnopqrst.supabase.co",RUNNER_MEDIA_STORAGE_KEY:"sb_publishable_fixture_only",RUNNER_MEDIA_STORAGE_EMAIL:"fixture@example.invalid",RUNNER_MEDIA_STORAGE_PASSWORD:"fixture-password-only-123",RUNNER_MEDIA_STORAGE_USER_ID:user};
const bytes=Buffer.from([255,216,255,...Array(16).fill(1),255,217]);
function fixture({wrongUser=false,authFail=false}={}){
 let time=0;const calls=[];
 const runtime=createSignedMediaRuntime({env,now:()=>time,post:async(url,body,options)=>{
  calls.push(url);assert.equal(options.maxRedirects,0);
  if(url.includes("/auth/")){
   if(authFail)throw Error("PRIVATE_PASSWORD");
   return {data:{user:{id:wrongUser?"22222222-2222-4222-8222-222222222222":user},access_token:"fixture.session.token",expires_in:3600}};
  }
  if(url.includes("/object/sign/"))return {data:{signedURL:url.slice(env.RUNNER_MEDIA_STORAGE_URL.length+"/storage/v1".length)+"?token=fixture.signed.token"}};
  return {data:{}};
 }});
 return {runtime,calls,advance:ms=>time+=ms};
}
test("storage is explicitly opt-in and incomplete or secret-key configuration fails",()=>{
 assert.equal(createSignedMediaRuntime({env:{},post:()=>{}}),null);
 assert.throws(()=>createSignedMediaRuntime({env:{...env,RUNNER_MEDIA_STORAGE_KEY:"sb_secret_fixture"},post:()=>{}}),/configuration_invalid/);
});
test("concurrent uploads share one scoped login and cache expires",async()=>{
 const x=fixture();
 await Promise.all([x.runtime.uploadImage(bytes,"image/jpeg"),x.runtime.uploadImage(bytes,"image/jpeg")]);
 assert.equal(x.calls.filter(x=>x.includes("/auth/")).length,1);
 x.advance(901000);
 await x.runtime.uploadImage(bytes,"image/jpeg");
 assert.equal(x.calls.filter(x=>x.includes("/auth/")).length,2);
});
test("wrong login identity and failed login never upload or leak password",async()=>{
 for(const options of [{wrongUser:true},{authFail:true}]){
  const x=fixture(options);
  await assert.rejects(x.runtime.uploadImage(bytes,"image/jpeg"),{message:options.wrongUser?"storage_auth_invalid":"storage_auth_failed"});
  assert.equal(x.calls.length,1);
 }
});
test("ten upload attempts per hour in pilot",async()=>{
 const x=fixture();
 for(let i=0;i<10;i++)await x.runtime.uploadImage(bytes,"image/jpeg");
 await assert.rejects(x.runtime.uploadImage(bytes,"image/jpeg"),/storage_pilot_quota/);
 assert.equal(x.calls.length,21);
 x.advance(3600001);
 await x.runtime.uploadImage(bytes,"image/jpeg");
});
