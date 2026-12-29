"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {inspect,safePath}=require("../scripts/altare-local-changes-probe.cjs");
test("read-only probe identifies blocking changes without reading private data",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-probe-"));
 try{
  fs.mkdirSync(path.join(root,"runner-gitplog-a6350f2"));
  const logs=[],calls=[];
  const result=inspect(root,{log:x=>logs.push(x),invoke:(cmd,args,opts)=>{
   assert.equal(cmd,"git");assert.equal(args[0],"--no-optional-locks");assert.equal(opts.env.GIT_OPTIONAL_LOCKS,"0");calls.push(args);
   return {status:0,stdout:args.includes("rev-parse")?"a".repeat(40)+"\n":" M src/config/config.js\0?? src/utils/fixture.js\0 M src/sessions/private/creds.json\0"};
  }});
  assert.deepEqual(result,{head:"a".repeat(40),count:3,blocking:2});
  assert.equal(calls.length,2);assert.match(logs.join("\n"),/src\/utils\/fixture.js/);assert.doesNotMatch(logs.join("\n"),/private\/creds/);
  assert.equal(safePath("src/utils/ordinary.js"),"src/utils/ordinary.js");
  assert.equal(safePath("src/database/storage/users.json"),"[private runtime path]");
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
