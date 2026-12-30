"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os");
const {Readable}=require("node:stream");
const {createLocalMedia,convertMp3}=require("../src/utils/runnerLocalMedia");
const id="abcdefghijk",link="https://www.youtube.com/watch?v="+id;
const first={videoId:id,title:"Synthetic track",author:{name:"Fixture"},seconds:1};
const second={...first,videoId:"12345678901",title:"Other"};
test("local search selects first result without API credentials, per-video allowlist or owner context",async()=>{
 const queries=[];
 const local=createLocalMedia({search:async q=>{queries.push(q);return typeof q==="string"?{videos:[first,second]}:first;}});
 const tracks=await local.searchTracks("fixture");
 assert.equal(tracks.length,1);assert.equal(tracks[0].videoId,id);
 assert.equal(tracks[0].link,link);assert.equal(tracks[0].duration_ms,1000);
 assert.equal((await local.searchTracks(link))[0].videoId,id);
 assert.deepEqual(queries,["fixture",{videoId:id}]);
});
test("local audio pipeline uses v5 metadata, one stream, private temporary paths and cleans up",async()=>{
 const raw=Buffer.from("synthetic source"),mp3=Buffer.from("synthetic conversion");
 let input,output,downloads=0;
 class Ytdl{
  async getInfo(url,options){assert.equal(url,link);assert.ok(options.signal);return {videoDetails:{id,title:"Synthetic",lengthSeconds:1,author:{name:"Fixture"}},formats:[{hasAudio:true,hasVideo:false}]};}
  download(info,options){downloads++;assert.equal(info.videoDetails.id,id);assert.equal(options.quality,1);assert.equal(options.filter.hasVideo,false);return Readable.from([raw]);}
 }
 const local=createLocalMedia({loadSdk:async()=>({Ytdl,Quality:{HighestAudio:1}}),convert:async(i,o)=>{input=i;output=o;assert.deepEqual(await fs.readFile(i),raw);assert.equal((await fs.stat(i)).mode&0o777,0o600);await fs.writeFile(o,mp3);}});
 const result=await local.downloadTrack(link);
 assert.equal(downloads,1);assert.deepEqual(result.buffer,mp3);assert.equal(result.mimetype,"audio/mpeg");assert.equal(result.fileName,"Synthetic.mp3");
 await assert.rejects(fs.stat(input),{code:"ENOENT"});await assert.rejects(fs.stat(output),{code:"ENOENT"});
});
test("local backend rejects invalid video URLs, unavailable formats and sanitizes SDK failures",async()=>{
 let downloads=0;
 class Ytdl{
  async getInfo(){return {videoDetails:{id,lengthSeconds:1},formats:[{hasAudio:true,hasVideo:false,isDrm:true}]};}
  download(){downloads++;return Readable.from([]);}
 }
 const local=createLocalMedia({loadSdk:async()=>({Ytdl,Quality:{HighestAudio:1}})});
 await assert.rejects(local.downloadTrack("https://example.invalid/private"),{code:"PLAY_INVALID_VIDEO"});
 await assert.rejects(local.downloadTrack(link),{code:"PLAY_NO_AUDIO"});
 assert.equal(downloads,0);
 const broken=createLocalMedia({loadSdk:async()=>{throw Error("private fixture");}});
 await assert.rejects(broken.downloadTrack(link),error=>error.code==="PLAY_LOCAL_DOWNLOAD_FAILED"&&!error.message.includes("private fixture"));
});
test("local FFmpeg conversion validates actual MP3 from synthetic PCM WAV",async t=>{
 const {spawnSync}=require("node:child_process");
 if(["ffmpeg","ffprobe"].some(bin=>spawnSync(bin,["-version"],{timeout:5000}).status!==0))return t.skip("local media binaries unavailable");
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"runner-local-test-"));
 try{
  const input=path.join(dir,"fixture.wav"),output=path.join(dir,"fixture.mp3");
  const wav=Buffer.alloc(44+16000);
  wav.write("RIFF",0);wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(16000,40);
  for(let i=0;i<8000;i++)wav.writeInt16LE(Math.round(1000*Math.sin(i*2*Math.PI*440/8000)),44+i*2);
  await fs.writeFile(input,wav);
  await convertMp3(input,output,AbortSignal.timeout(15000));assert.ok((await fs.stat(output)).size>0);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test("local diagnostic retains safe provider code and stage without raw messages or URLs",async()=>{
 class Ytdl{async getInfo(){throw Object.assign(Error("https://private.invalid/token"),{code:"REQUEST_FAILED",cause:Object.assign(Error("secret"),{code:"ECONNRESET",status:503})});}}
 const local=createLocalMedia({loadSdk:async()=>({Ytdl,Quality:{HighestAudio:1}})});
 await assert.rejects(local.downloadTrack(link),e=>e.code==="PLAY_LOCAL_DOWNLOAD_FAILED"&&e.localPhase==="metadata"&&e.providerCode==="REQUEST_FAILED"&&e.providerCause==="ECONNRESET"&&e.status===503&&!JSON.stringify(e).includes("secret")&&!e.message.includes("private.invalid"));
 const broken=createLocalMedia({loadSdk:async()=>{throw Object.assign(Error("private"),{code:"ERR_MODULE_NOT_FOUND"});}});
 await assert.rejects(broken.downloadTrack(link),e=>e.localPhase==="sdk_import"&&e.providerCode==="ERR_MODULE_NOT_FOUND");
});

test("local media reuses one SDK instance across successful independent calls",async()=>{
 let loads=0,constructs=0,lookups=0;
 class Ytdl{
  constructor(){constructs++;}
  async getInfo(){lookups++;return {videoDetails:{id,lengthSeconds:1},formats:[{hasAudio:true,hasVideo:false}]};}
  download(){return Readable.from([Buffer.from("fixture")]);}
 }
 const local=createLocalMedia({loadSdk:async()=>{loads++;return {Ytdl,Quality:{HighestAudio:1}};},convert:async(i,o)=>fs.writeFile(o,"fixture mp3")});
 await local.downloadTrack(link);await local.downloadTrack(link);
 assert.equal(loads,1);assert.equal(constructs,1);assert.equal(lookups,2);
});
test("provider BOT_CHECK is propagated without retry or replacement client",async()=>{
 let loads=0,lookups=0,downloads=0;
 class Ytdl{
  async getInfo(){lookups++;throw Object.assign(Error("provider refused"),{code:"BOT_CHECK"});}
  download(){downloads++;return Readable.from([]);}
 }
 const local=createLocalMedia({loadSdk:async()=>{loads++;return {Ytdl,Quality:{HighestAudio:1}};}});
 await assert.rejects(local.downloadTrack(link),e=>e.localPhase==="metadata"&&e.providerCode==="BOT_CHECK");
 assert.equal(loads,1);assert.equal(lookups,1);assert.equal(downloads,0);
});
test("failed SDK initialization does not cache a broken instance",async()=>{
 let loads=0;
 class Ytdl{
  async getInfo(){return {videoDetails:{id,lengthSeconds:1},formats:[{hasAudio:true,hasVideo:false,isDrm:true}]};}
 }
 const local=createLocalMedia({loadSdk:async()=>{if(++loads===1)throw Object.assign(Error("fixture"),{code:"ERR_MODULE_NOT_FOUND"});return {Ytdl,Quality:{HighestAudio:1}};}});
 await assert.rejects(local.downloadTrack(link),e=>e.localPhase==="sdk_import");
 await assert.rejects(local.downloadTrack(link),{code:"PLAY_NO_AUDIO"});assert.equal(loads,2);
});
