"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAdmin,installedCommit,formatDiagnostics}=require("../src/utils/altareAdmin");
const chat="123@s.whatsapp.net",ctx={chat,isOwner:true,isGroup:false,message:{key:{remoteJid:chat,fromMe:false}}},sha="a".repeat(40);
test("installed revision is read through a fixed executable and sanitized environment",async()=>{
 const result=await installedCommit({root:"/fixture",execute:async(bin,args,opts)=>{
  assert.equal(bin,"git");assert.deepEqual(args,["rev-parse","--verify","HEAD"]);assert.equal(opts.cwd,"/fixture");assert.equal(opts.env.GIT_TERMINAL_PROMPT,"0");
  assert.ok(!Object.keys(opts.env).some(k=>/TOKEN|KEY|SECRET/i.test(k)));
  return {stdout:sha+"\n"};
 }});
 assert.equal(result,sha);
 assert.equal(await installedCommit({execute:async()=>({stdout:"invalid"})}),null);
 assert.equal(await installedCommit({execute:async()=>{throw Error("fixture");}}),null);
});
test("admin rejects groups, non-owners and forged message context before reading state",async()=>{
 let calls=0;
 const admin=createAdmin({revision:async()=>{calls++;return sha;}});
 for(const c of [{...ctx,isOwner:false},{...ctx,isGroup:true},{...ctx,message:{key:{remoteJid:"other",fromMe:false}}},{...ctx,message:{key:{remoteJid:chat,fromMe:true}}}]){
  await assert.rejects(admin.version(c),{code:"forbidden"});
  await assert.rejects(admin.diagnostics(c),{code:"forbidden"});
 }
 assert.equal(calls,0);
});
test("diagnostics return only structured runtime values and handle unavailable disk",async()=>{
 const admin=createAdmin({revision:async()=>sha,stats:async()=>({bavail:100,bsize:1048576}),memory:()=>({rss:2*1048576}),uptime:()=>42.9,runtime:()=>({node:"24.24.0",platform:"linux",arch:"x64",host:"altare"})});
 const r=await admin.diagnostics(ctx);
 assert.equal(r.commit,sha);assert.equal(r.diskFreeMiB,100);assert.equal(r.rssMiB,2);assert.equal(r.uptimeSeconds,42);
 assert.match(formatDiagnostics(r),/Disco livre: 100 MiB/);
 const unavailable=createAdmin({revision:async()=>null,stats:async()=>{throw Error("fixture");}});
 assert.equal((await unavailable.diagnostics(ctx)).diskFreeMiB,null);
});
test("new commands reject arbitrary arguments and unauthorized contexts",async()=>{
 for(const name of ["versao","diagnostico"]){
  const cmd=require("../src/commands/owner/"+name);
  const replies=[];const reply=async s=>replies.push(s);
  assert.deepEqual(await cmd.execute({...ctx,isOwner:false,reply}),{ok:false});
  assert.deepEqual(await cmd.execute({...ctx,args:["arbitrary"],prefix:"7",reply}),{ok:false});
  assert.match(replies[1],/sem argumentos/);
 }
});
