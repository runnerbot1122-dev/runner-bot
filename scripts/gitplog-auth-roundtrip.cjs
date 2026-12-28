"use strict";
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const sdk=require("gitplog");
async function main(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"gitplog-auth-fixture-"));
 try{
  const initial=await sdk.useMultiFileAuthState(dir);
  assert.equal(initial.state.creds.registered,false);
  const names=["noiseKey","signedIdentityKey","signedPreKey"];
  for(const n of names)assert.ok(initial.state.creds[n],n);
  await initial.saveCreds();
  const preKey={public:Buffer.alloc(32,11),private:Buffer.alloc(32,12)};
  const session=Buffer.from([1,2,3,4]);
  await initial.state.keys.set({"pre-key":{"123":preKey},session:{"synthetic":session}});
  const reopened=await sdk.useMultiFileAuthState(dir);
  for(const n of names)assert.deepEqual(reopened.state.creds[n],initial.state.creds[n]);
  assert.equal(reopened.state.creds.registered,false);
  const read=await reopened.state.keys.get("pre-key",["123","missing"]);
  assert.deepEqual(Buffer.from(read["123"].public),preKey.public);
  assert.deepEqual(Buffer.from(read["123"].private),preKey.private);
  assert.ok(read.missing==null);
  const got=await reopened.state.keys.get("session",["synthetic"]);
  assert.deepEqual(Buffer.from(got.synthetic),session);
  await reopened.state.keys.set({"pre-key":{"123":null},session:{"synthetic":null}});
  const third=await sdk.useMultiFileAuthState(dir);
  assert.ok((await third.state.keys.get("pre-key",["123"]))["123"]==null);
  assert.ok((await third.state.keys.get("session",["synthetic"])).synthetic==null);
  console.log("GITPLOG_SYNTHETIC_AUTH_ROUNDTRIP_OK");
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error("GITPLOG_SYNTHETIC_AUTH_FAILED",e?.code||e?.message);process.exitCode=1;});
