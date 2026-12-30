"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPreviewCommand,report}=require("../src/utils/altareReleasePreview");
const a="a".repeat(40),b="b".repeat(40),c="c".repeat(40),jid="123@s.whatsapp.net",key={remoteJid:jid,fromMe:true,id:"PREVIEW1"};
const plan={revision:b,from:{[a]:["src/utils/example.js"]}};
function fixture({current=a,readPlan=async()=>plan,supervised=true,override={}}={}){
 const messages=[],calls=[];
 const ctx={chat:jid,prefix:"7",isOwner:true,isGroup:false,message:{key:{remoteJid:jid,fromMe:false}},args:[],reply:async s=>messages.push({text:s}),sock:{sendMessage:async(j,p)=>{assert.equal(j,jid);messages.push(p);return {key};}},...override};
 const cmd=createPreviewCommand({revision:async()=>{calls.push("revision");return current;},readPlan:async()=>{calls.push("plan");return readPlan();},getName:()=>"Meu Bot",supervised:()=>supervised});
 return {cmd,ctx,messages,calls};
}
test("preview uses a single editable message and actual read-only milestones",async()=>{
 const f=fixture();assert.deepEqual(await f.cmd.execute(f.ctx),{ok:true,status:"available"});
 assert.deepEqual(f.calls,["revision","plan"]);
 assert.deepEqual(f.messages.map(x=>Number(x.text.match(/\] (\d+)%/)[1])),[0,30,70,100]);
 assert.ok(f.messages.slice(1).every(x=>x.edit.id===key.id&&x.edit.remoteJid===jid));
 assert.match(f.messages.at(-1).text,/Arquivos previstos: 1/);assert.match(f.messages.at(-1).text,/7atualizar/);
 assert.doesNotMatch(f.messages.at(-1).text,/Atualização aplicada/);
});
test("current and unsupported revisions are distinguished",async()=>{
 assert.equal(report(b,plan).status,"current");assert.equal(report(c,plan).status,"unsupported");
 const f=fixture({current:c});assert.equal((await f.cmd.execute(f.ctx)).status,"unsupported");assert.doesNotMatch(f.messages.at(-1).text,/7atualizar/);
});
test("a read-only preview does not promise update capability without launcher",async()=>{
 const f=fixture({supervised:false});await f.cmd.execute(f.ctx);assert.match(f.messages.at(-1).text,/ainda não está ativo/);
});
test("nonowner, group, internal and argument calls do not read release data",async()=>{
 for(const override of [{isOwner:false},{isGroup:true},{isInternal:true},{aiToolCall:true},{args:["main"]}]){
  const f=fixture({override});assert.equal((await f.cmd.execute(f.ctx)).ok,false);assert.deepEqual(f.calls,[]);
 }
});
test("unavailable manifest never shows completed preview",async()=>{
 const f=fixture({readPlan:async()=>{throw Object.assign(Error("fixture"),{code:"RELEASE_PLAN_UNAVAILABLE"});}});
 assert.equal((await f.cmd.execute(f.ctx)).ok,false);assert.match(f.messages.at(-1).text,/Nenhuma revisão publicada/);assert.doesNotMatch(f.messages.at(-1).text,/100%/);
});
