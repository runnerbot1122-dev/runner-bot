"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {selectPublicMedia,readLimitedMedia,catboxUrl,pollImageCompatible}=require("../src/utils/publicMediaLink");
const img={mimetype:"image/jpeg",fileLength:20};
test("direct and quoted ordinary media use the actual media object",()=>{
 assert.equal(selectPublicMedia({message:{imageMessage:img}}).content,img);
 const q=selectPublicMedia({message:{extendedTextMessage:{contextInfo:{quotedMessage:{imageMessage:img},participant:"123@s.whatsapp.net"}}}});
 assert.equal(q.content,img);assert.equal(q.quoted,true);
});
test("temporary and view-once media are blocked even inside quoted wrappers",()=>{
 for(const m of [{viewOnceMessageV2:{message:{imageMessage:img}}},{ephemeralMessage:{message:{imageMessage:img}}},{imageMessage:{...img,viewOnce:true}},{imageMessage:{...img,contextInfo:{expiration:60}}}]){
  assert.throws(()=>selectPublicMedia({message:m}),/private_media/);
  assert.throws(()=>selectPublicMedia({message:{extendedTextMessage:{contextInfo:{quotedMessage:m}}}}),/private_media/);
 }
});
test("stream limit checked before download and while streaming",async()=>{
 let calls=0;
 const download=async()=>{calls++;return (async function*(){yield Buffer.alloc(10);yield Buffer.alloc(11);})();};
 await assert.rejects(readLimitedMedia({type:"imageMessage",content:{fileLength:21}},download,{limit:20}),/media_size_limit/);
 assert.equal(calls,0);
 await assert.rejects(readLimitedMedia({type:"imageMessage",content:{}},download,{limit:20}),/media_size_limit/);
 assert.equal(calls,1);
 assert.equal((await readLimitedMedia({type:"imageMessage",content:{}},download,{limit:21})).length,21);
});
test("only direct HTTPS Catbox file URLs accepted",()=>{
 assert.equal(catboxUrl(" https://files.catbox.moe/abc123.jpg\n"),"https://files.catbox.moe/abc123.jpg");
 for(const u of ["http://files.catbox.moe/a.jpg","https://files.catbox.moe.evil.com/a.jpg","https://user@files.catbox.moe/a.jpg","https://files.catbox.moe/a.jpg?token=x","https://files.catbox.moe/a/b.jpg","https://files.catbox.moe:444/a.jpg"])assert.throws(()=>catboxUrl(u));
});
test("poll hint checks file signatures and size, not just MIME",()=>{
 const jpg=Buffer.from([255,216,255,...Array(16).fill(1),255,217]);
 assert.equal(pollImageCompatible(jpg,"image/jpeg"),true);
 assert.equal(pollImageCompatible(jpg,"image/png"),false);
 assert.equal(pollImageCompatible(Buffer.alloc(2*1024*1024+1),"image/jpeg"),false);
});

test("gerarlink accepts an ordinary quoted image without additional arguments",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const helper=require("../src/utils/publicMediaLink");
 const source=fs.readFileSync(path.join(__dirname,"../src/commands/member/gerarlink.js"),"utf8");
 const sdkImport=/require\(\s*["\x27](@whiskeysockets\/baileys|gitplog)["\x27]\s*\)/.exec(source);
 assert.ok(sdkImport,"expected one reviewed SDK import in gerarlink");
 const sdkPackage=sdkImport[1];
 const bytes=Buffer.from([255,216,255,...Array(16).fill(1),255,217]);
 const calls=[],replies=[];
 class Form {append(){} getHeaders(){return {};} getLengthSync(){return bytes.length+100;}}
 const module={exports:{}};
 vm.runInNewContext(source,{module,Buffer,Error,require:id=>{
  if(id==="axios")return {post:async(url)=>{calls.push(url);return {data:"https://files.catbox.moe/test.jpg"};}};
  if(id==="form-data")return Form;
  if(id===sdkPackage)return {downloadContentFromMessage:async()=> (async function*(){yield bytes;})()};
  if(id==="../../utils/replyNYX")return async(ctx,text)=>{replies.push(text);};
  if(id==="../../utils/publicMediaLink")return helper;
  if(id==="../../utils/soundStickerKit")return {};
  throw Error("unexpected dependency");
 }});
 await module.exports.execute({prefix:"7",args:[],message:{message:{extendedTextMessage:{contextInfo:{quotedMessage:{imageMessage:{mimetype:"image/jpeg",fileLength:bytes.length}}}}}},react:async()=>{},reply:async()=>{}});
 assert.deepEqual(calls,["https://catbox.moe/user/api.php"]);
 assert.match(replies.at(-1),/Link público gerado/);
 assert.match(replies.at(-1),/Nome :: https:\/\/files.catbox.moe\/test.jpg/);
});

test("upload failures report safe stage-specific diagnosis, never raw response contents",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const helper=require("../src/utils/publicMediaLink");
 const source=fs.readFileSync(path.join(__dirname,"../src/commands/member/gerarlink.js"),"utf8");
 const sdkImport=/require\(\s*["\x27](@whiskeysockets\/baileys|gitplog)["\x27]\s*\)/.exec(source);
 assert.ok(sdkImport,"expected one reviewed SDK import in gerarlink");
 const sdkPackage=sdkImport[1];
 const bytes=Buffer.from([255,216,255,...Array(16).fill(1),255,217]);
 for(const [failure,expected] of [
  [{response:{status:403,data:"PRIVATE_RESPONSE"}},"CATBOX_HTTP_403"],
  [{response:{status:503,data:"PRIVATE_RESPONSE"}},"CATBOX_HTTP_503"],
  [{code:"ENOTFOUND",message:"PRIVATE_RESPONSE"},"CATBOX_ENOTFOUND"],
  [{code:"ECONNABORTED",message:"PRIVATE_RESPONSE"},"CATBOX_ECONNABORTED"],
  [null,"CATBOX_INVALID_RESPONSE"]
 ]){
  const replies=[],logs=[],module={exports:{}};
  class Form{append(){}getHeaders(){return {"content-type":"multipart/form-data; boundary=fixture"};}getLengthSync(){return 256;}}
  vm.runInNewContext(source,{module,Buffer,Error,Number,console:{warn:(...a)=>logs.push(a.join(" "))},require:id=>{
   if(id==="axios")return {post:async(url,form,options)=>{
    assert.equal(options.headers["Content-Length"],256);
    assert.equal(options.maxRedirects,0);
    if(failure)throw failure;
    return {data:"PRIVATE_RESPONSE"};
   }};
   if(id==="form-data")return Form;
   if(id===sdkPackage)return {downloadContentFromMessage:async()=> (async function*(){yield bytes;})()};
   if(id==="../../utils/replyNYX")return async(ctx,text)=>{replies.push(text);};
   if(id==="../../utils/publicMediaLink")return helper;
   if(id==="../../utils/soundStickerKit")return {};
   throw Error("unexpected dependency");
  }});
  await module.exports.execute({prefix:"7",args:[],message:{message:{imageMessage:{mimetype:"image/jpeg",fileLength:bytes.length}}},react:async()=>{},reply:async()=>{}});
  assert.ok(replies.at(-1).includes(expected));
  assert.ok(logs.at(-1).includes(expected));
  assert.doesNotMatch(JSON.stringify([replies,logs]),/PRIVATE_RESPONSE/);
 }
});
