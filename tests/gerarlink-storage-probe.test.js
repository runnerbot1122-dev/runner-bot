"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {run,png,readPrivateConfig}=require("../scripts/gerarlink-storage-probe.cjs");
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

test("Altare noninteractive config accepts private regular file only",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"runner-storage-config-test-"));
 try{
  const {loadAltareStorageConfig}=require("../scripts/altare-storage-config.cjs");
  assert.deepEqual(loadAltareStorageConfig(tmp),{status:"NOT_CONFIGURED",env:{}});
  const file=path.join(tmp,".altare-storage.env");
  const content=[
   "RUNNER_MEDIA_STORAGE_URL="+origin,
   "RUNNER_MEDIA_STORAGE_KEY=sb_publishable_fixture_only",
   "RUNNER_MEDIA_STORAGE_USER_ID="+uid,
   "RUNNER_MEDIA_STORAGE_EMAIL=fixture@example.invalid",
   'RUNNER_MEDIA_STORAGE_PASSWORD="fixture-password-123#quoted"'
  ].join("\n")+"\n";
  fs.writeFileSync(file,content,{mode:0o600});
  assert.deepEqual(readPrivateConfig(file),{origin,key:"sb_publishable_fixture_only",uid,email:"fixture@example.invalid",password:"fixture-password-123#quoted"});
  const loaded=loadAltareStorageConfig(tmp);
  assert.equal(loaded.status,"CONFIGURED");
  assert.equal(loaded.env.RUNNER_MEDIA_LINK_PROVIDER,"supabase");
  assert.equal(loaded.env.RUNNER_MEDIA_STORAGE_USER_ID,uid);
  assert.equal(loaded.env.RUNNER_MEDIA_STORAGE_PASSWORD,"fixture-password-123#quoted");
  fs.chmodSync(file,0o644);
  assert.throws(()=>readPrivateConfig(file),{message:"PRIVATE_CONFIG_INVALID"});
  assert.deepEqual(loadAltareStorageConfig(tmp),{status:"INVALID",env:{RUNNER_MEDIA_LINK_PROVIDER:"supabase"}});
  fs.chmodSync(file,0o600);
  const link=path.join(tmp,"symlink");
  fs.symlinkSync(file,link);
  assert.throws(()=>readPrivateConfig(link),{message:"PRIVATE_CONFIG_INVALID"});
  fs.writeFileSync(file,content+"UNEXPECTED_KEY=private-value\n");
  assert.throws(()=>readPrivateConfig(file),{message:"PRIVATE_CONFIG_INVALID"});
  fs.writeFileSync(file,"RUNNER_MEDIA_STORAGE_URL="+origin);
  assert.throws(()=>readPrivateConfig(file),{message:"PRIVATE_CONFIG_INVALID"});
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
