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
