"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createSignedMediaStorage}=require("../src/utils/signedMediaStorage");
const host="https://abcdefghijklmnopqrst.supabase.co";
const user="11111111-1111-4111-8111-111111111111",id="22222222-2222-4222-8222-222222222222";
const object="runner-media-private/"+user+"/"+id+".jpg";
const bytes=Buffer.from([255,216,255,...Array(16).fill(1),255,217]);
function fixture(overrides={}){
 const calls=[];
 const adapter=createSignedMediaStorage({projectUrl:host,publishableKey:"sb_publishable_fixture_only",getSession:async()=>({userId:user,accessToken:"fixture.session.signature"}),uuid:()=>id,post:async(url,body,options)=>{
  calls.push({url,body,options});
  return {data:{signedURL:"/object/sign/"+object+"?token=fixture.signed.token"}};
 },...overrides});return {adapter,calls};
}
test("authenticated private upload then one-hour signed URL with no overwrite",async()=>{
 const {adapter,calls}=fixture();
 assert.deepEqual(await adapter.uploadImage(bytes,"image/jpeg"),{url:host+"/storage/v1/object/sign/"+object+"?token=fixture.signed.token",expiresIn:3600});
 assert.equal(calls.length,2);
 assert.equal(calls[0].url,host+"/storage/v1/object/"+object);
 assert.equal(calls[0].body,bytes);
 assert.equal(calls[0].options.headers["x-upsert"],"false");
 assert.equal(calls[0].options.headers.Authorization,"Bearer fixture.session.signature");
 assert.equal(calls[0].options.maxRedirects,0);
 assert.deepEqual(calls[1].body,{expiresIn:3600});
});
test("reject untrusted origins and secret key configuration",()=>{
 for(const projectUrl of ["http://abcdefghijklmnopqrst.supabase.co",host+"/evil","https://abcdefghijklmnopqrst.supabase.co.evil.com"])assert.throws(()=>fixture({projectUrl}),/configuration_invalid/);
 assert.throws(()=>fixture({publishableKey:"sb_secret_fixture_only"}),/configuration_invalid/);
});
test("invalid image or session never uploads",async()=>{
 const {adapter,calls}=fixture();
 await assert.rejects(adapter.uploadImage(Buffer.alloc(10),"image/jpeg"),/image_invalid/);
 assert.equal(calls.length,0);
 const x=fixture({getSession:async()=>({userId:"../evil",accessToken:"fixture.session.signature"})});
 await assert.rejects(x.adapter.uploadImage(bytes,"image/jpeg"),/session_invalid/);
 assert.equal(x.calls.length,0);
});
test("upload refusal does not sign or retry and does not leak provider response",async()=>{
 let calls=0;
 const {adapter}=fixture({post:async()=>{calls++;throw Error("PRIVATE_RESPONSE");}});
 await assert.rejects(adapter.uploadImage(bytes,"image/jpeg"),{message:"storage_upload_failed"});
 assert.equal(calls,1);
});
test("reject wrong signed URL origin, object or extra query parameters",async()=>{
 for(const signedURL of ["https://evil.test/file?token=a.b.c","/object/sign/other/file.jpg?token=a.b.c","/object/sign/"+object+"?token=a.b.c&other=value"]){
  const {adapter}=fixture({post:async()=>({data:{signedURL}})});
  await assert.rejects(adapter.uploadImage(bytes,"image/jpeg"),/signed_url_invalid/);
 }
});
