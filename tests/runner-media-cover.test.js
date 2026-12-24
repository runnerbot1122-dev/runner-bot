"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {loadCover,prepareCoverHeader,MAX_COVER_BYTES}=require("../src/utils/runnerMediaCover");
const sha="a".repeat(64),id="local-library:"+sha;
const custom=Buffer.from([255,216,255,1,255,217]),fallback=Buffer.from([255,216,255,2,255,217]);
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"runner-cover-"));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 await fs.mkdir(path.join(dir,"menus"));
 await fs.mkdir(path.join(dir,"runner-media-covers"));
 await fs.writeFile(path.join(dir,"menus","downloads.jpg"),fallback);
 return {assetsDir:dir,customFile:path.join(dir,"runner-media-covers",sha+".jpg")};
}
test("existing default cover is a bounded local JPEG",async()=>{assert.ok((await loadCover(id)).length>0);});
test("custom cover preferred, otherwise default",async t=>{
 const f=await fixture(t);
 assert.deepEqual(await loadCover(id,f),fallback);
 await fs.writeFile(f.customFile,custom);
 assert.deepEqual(await loadCover(id,f),custom);
 await fs.writeFile(f.customFile,"not a jpeg");
 assert.deepEqual(await loadCover(id,f),fallback);
 await fs.writeFile(f.customFile,Buffer.alloc(MAX_COVER_BYTES+1));
 assert.deepEqual(await loadCover(id,f),fallback);
});
test("untrusted IDs and symlinks cannot choose arbitrary files",async t=>{
 const f=await fixture(t);
 assert.equal(await loadCover("../../secret",f),null);
 await fs.symlink(path.join(f.assetsDir,"menus","downloads.jpg"),f.customFile);
 assert.deepEqual(await loadCover(id,f),fallback);
});
test("Baileys receives image header; failed upload leaves menu usable",async()=>{
 const upload=()=>{},imageMessage={url:"fixture"};
 const opts={trackId:id,upload,load:async()=>custom,prepareMedia:async(data,options)=>{assert.deepEqual(data.image,custom);assert.equal(options.upload,upload);return {imageMessage};},createHeader:value=>value};
 assert.deepEqual(await prepareCoverHeader(opts),{title:" ",hasMediaAttachment:true,imageMessage});
 assert.equal(await prepareCoverHeader({...opts,prepareMedia:async()=>{throw Error("upload failed");}}),undefined);
 assert.equal(await prepareCoverHeader({...opts,load:async()=>null}),undefined);
 assert.equal(await prepareCoverHeader({...opts,prepareMedia:async()=>({})}),undefined);
});

const {loadVideoCover}=require("../src/utils/runnerMediaCover");
const videoLink="https://www.youtube.com/watch?v=abcdefghijk";
test("original thumbnail uses only the selected video's ID and fixed image host",async()=>{
 let calls=0;
 const result=await loadVideoCover(videoLink,{fetchImpl:async(url,options)=>{
   calls++;assert.equal(url,"https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg");
   assert.equal(options.redirect,"error");assert.ok(options.signal);
   return new Response(custom,{headers:{"content-type":"image/jpeg"}});
 }});
 assert.deepEqual(result,custom);assert.equal(calls,1);
 for(const invalid of [undefined,"http://www.youtube.com/watch?v=abcdefghijk","https://example.org/watch?v=abcdefghijk",videoLink+"&extra=1"]){
   assert.equal(await loadVideoCover(invalid,{fetchImpl:async()=>assert.fail("unexpected request")}),null);
 }
});
test("thumbnail rejects oversized, malformed and non-image responses",async()=>{
 for(const response of [
   new Response(Buffer.alloc(MAX_COVER_BYTES+1),{headers:{"content-type":"image/jpeg"}}),
   new Response("invalid",{headers:{"content-type":"image/jpeg"}}),
   new Response(custom,{headers:{"content-type":"text/html"}}),
   new Response(null,{status:404})
 ]){
   assert.equal(await loadVideoCover(videoLink,{fetchImpl:async()=>response}),null);
 }
 assert.equal(await loadVideoCover(videoLink,{fetchImpl:async()=>{throw Error("network");}}),null);
});
test("original thumbnail is passed to Baileys; unknown video has no header",async()=>{
 const upload=()=>{},imageMessage={url:"fixture"};
 const opts={upload,prepareMedia:async({image})=>{assert.deepEqual(image,custom);return {imageMessage};},createHeader:v=>v};
 const header=await prepareCoverHeader({...opts,load:()=>loadVideoCover(videoLink,{fetchImpl:async()=>new Response(custom,{headers:{"content-type":"image/jpeg"}})})});
 assert.equal(header.imageMessage,imageMessage);
 assert.equal(await prepareCoverHeader({...opts,load:()=>loadVideoCover(undefined)}),undefined);
});
