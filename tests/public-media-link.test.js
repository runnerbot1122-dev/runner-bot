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
