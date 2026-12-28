"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const helper=require("../src/utils/publicMediaLink");
const bytes=Buffer.from([255,216,255,...Array(16).fill(1),255,217]);
const sender="123@s.whatsapp.net",chat="123-456@g.us";
function fixture({fail=false}={}){
 const source=fs.readFileSync(path.join(__dirname,"../src/commands/member/gerarlink.js"),"utf8");
 const sdkImport=/require\(\s*["\x27](@whiskeysockets\/baileys|gitplog)["\x27]\s*\)/.exec(source);
 assert.ok(sdkImport,"expected one reviewed SDK import in gerarlink");
 const sdkPackage=sdkImport[1];
 const module={exports:{}},calls=[],replies=[],logs=[];
 vm.runInNewContext(source,{module,Buffer,Error,process:{env:{RUNNER_MEDIA_LINK_PROVIDER:"supabase"}},console:{warn:(...v)=>logs.push(v.join(" "))},require(id){
  if(id==="axios")return {post:async()=>{calls.push("unexpected-catbox");throw Error("unexpected");}};
  if(id==="form-data")return class {};
  if(id===sdkPackage)return {downloadContentFromMessage:async()=>{calls.push("download");return (async function*(){yield bytes;})();}};
  if(id==="../../utils/replyNYX")return async(_,text)=>replies.push(text);
  if(id==="../../utils/publicMediaLink")return helper;
  if(id==="../../utils/soundStickerKit")return {};
  if(id==="../../utils/signedMediaRuntime")return {createSignedMediaRuntime:()=>({uploadImage:async(b,m)=>{calls.push("signed-upload");assert.equal(b.length,bytes.length);assert.equal(m,"image/jpeg");if(fail)throw Error("storage_upload_failed");return {url:"https://example.invalid/signed",expiresIn:3600};}})};
  throw Error("unexpected dependency");
 }});
 const ctx={isOwner:true,isGroup:true,sender,chat,prefix:"7",args:[],message:{key:{remoteJid:chat,participant:sender,fromMe:false},message:{imageMessage:{mimetype:"image/jpeg",fileLength:bytes.length}}},react:async()=>{},reply:async()=>{}};
 return {run:()=>module.exports.execute(ctx),ctx,calls,replies,logs};
}
test("owner image uses only selected storage and communicates expiry",async()=>{
 const x=fixture();await x.run();assert.deepEqual(x.calls,["download","signed-upload"]);assert.match(x.replies.at(-1),/Expira em 1 hora/);
 const group=fixture();group.ctx.message.key.participant="777@lid";group.ctx.message.key.participantAlt=sender;
 group.ctx.message.message={extendedTextMessage:{contextInfo:{participant:"777@lid",quotedMessage:{imageMessage:{mimetype:"image/jpeg"}}}}};
 await group.run();assert.deepEqual(group.calls,["download","signed-upload"]);
 const direct=fixture();direct.ctx.chat="777@lid";direct.ctx.isGroup=false;direct.ctx.message.key={remoteJid:"777@lid",remoteJidAlt:sender,fromMe:false};
 await direct.run();assert.deepEqual(direct.calls,["download","signed-upload"]);
});
test("non-owner, third-party quote and internal request rejected before download",async()=>{
 for(const kind of ["non-owner","third-party","internal"]){
  const x=fixture();
  if(kind==="non-owner")x.ctx.isOwner=false;
  if(kind==="internal")x.ctx.isInternal=true;
  if(kind==="third-party")x.ctx.message.message={extendedTextMessage:{contextInfo:{participant:"999@s.whatsapp.net",quotedMessage:{imageMessage:{mimetype:"image/jpeg"}}}}};
  await x.run();assert.deepEqual(x.calls,[]);
 }
});
test("storage error never falls back to Catbox",async()=>{
 const x=fixture({fail:true});await x.run();assert.deepEqual(x.calls,["download","signed-upload"]);assert.match(x.replies.at(-1),/STORAGE_UPLOAD_FAILED/);assert.deepEqual(x.logs,["[GERARLINK] STORAGE_UPLOAD_FAILED"]);
});
