"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {manifestFor,rewriteSource,assertSingleLock,VERSION,INTEGRITY}=require("../scripts/prepare-gitplog-migration.cjs");
const old="@whiskeysockets/baileys";
test("full migration removes the official dependency rather than adding a second SDK",()=>{
 const original={dependencies:{[old]:"7.2.1",axios:"1.0.0"}},candidate=manifestFor(original);
 assert.deepEqual(candidate.dependencies,{axios:"1.0.0",gitplog:VERSION});
 assert.equal(original.dependencies[old],"7.2.1");
 const code='const a=require("'+old+'"); import b from "'+old+'/lib/a";';
 assert.equal(rewriteSource(code),'const a=require("gitplog"); import b from "gitplog/lib/a";');
 assert.equal(rewriteSource('manifest.name==="'+old+'"'),'manifest.name==="'+old+'"');
});
test("lock requires exact Gitplog identity and rejects a second provider even nested",()=>{
 const lock={lockfileVersion:3,packages:{"":{dependencies:{gitplog:VERSION}},"node_modules/gitplog":{version:VERSION,integrity:INTEGRITY,resolved:"https://registry.npmjs.org/gitplog/-/gitplog-1.1.1.tgz"}}};
 assert.equal(assertSingleLock(lock).secondarySdkCount,0);
 const duplicate=structuredClone(lock);duplicate.packages["node_modules/example/node_modules/"+old]={version:"7.2.1"};
 assert.throws(()=>assertSingleLock(duplicate),/SECOND_WHATSAPP_SDK_PRESENT/);
 const wrong=structuredClone(lock);wrong.packages["node_modules/gitplog"].integrity="sha512-bad";
 assert.throws(()=>assertSingleLock(wrong),/GITPLOG_LOCK_IDENTITY_INVALID/);
});
