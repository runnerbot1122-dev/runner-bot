"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {inventory,copyAuth,TARGET}=require("../scripts/altare-gitplog-preflight.cjs");
test("preflight copies private local auth without modifying source",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-gitplog-"));
 try{
  const src=path.join(root,"source"),dest=path.join(root,"copy");fs.mkdirSync(src);
  fs.writeFileSync(path.join(src,"creds.json"),'{"registered":true}');
  fs.writeFileSync(path.join(src,"session-fixture.json"),'{"fixture":true}');
  const before=inventory(src);
  assert.equal(copyAuth(src,dest),2);
  assert.deepEqual(inventory(src),before);assert.deepEqual(inventory(dest),before);
  assert.equal(fs.statSync(dest).mode&0o777,0o700);
  assert.equal(fs.statSync(path.join(dest,"creds.json")).mode&0o777,0o600);
  fs.writeFileSync(path.join(dest,"creds.json"),"{}");
  assert.deepEqual(inventory(src),before);
  assert.match(TARGET,/^[a-f0-9]{40}$/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("preflight rejects symlinks and non-auth files before copying",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-gitplog-"));
 try{
  const src=path.join(root,"source"),dest=path.join(root,"copy");fs.mkdirSync(src);
  fs.writeFileSync(path.join(src,"creds.json"),"{}");
  fs.symlinkSync(path.join(src,"creds.json"),path.join(src,"session-link.json"));
  assert.throws(()=>copyAuth(src,dest),/AUTH_FILE_INVALID/);
  assert.equal(fs.existsSync(dest),false);
  fs.unlinkSync(path.join(src,"session-link.json"));fs.writeFileSync(path.join(src,"unexpected.txt"),"fixture");
  assert.throws(()=>copyAuth(src,dest),/AUTH_FILENAME_INVALID/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
