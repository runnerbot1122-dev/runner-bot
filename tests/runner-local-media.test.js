"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os");
const {convertMp3}=require("../src/utils/runnerLocalMedia");
const {safeError,createDeadlineCall,boundedAudio,verifyMp3}=require("../src/utils/runnerAudioResponseSafety");

// These tests replace obsolete Ytdl-specific injection assertions. They do
// not claim that a live external provider works or contact any media website.
test("sanitizes external errors and preserves documented timeout and size codes",()=>{
 const e=safeError(Object.assign(Error("https://private.invalid/token"),{code:"SECRET"}),"PLAY_LOCAL_DOWNLOAD_FAILED");
 assert.equal(e.code,"PLAY_LOCAL_DOWNLOAD_FAILED");assert.equal(e.message,e.code);
 assert.equal(safeError({code:"PLAY_MP3_TOO_LARGE"},"PLAY_LOCAL_DOWNLOAD_FAILED").code,"PLAY_MP3_TOO_LARGE");
 const c=new AbortController();c.abort();
 assert.equal(safeError(Error("fixture"),"PLAY_SEARCH_FAILED",c.signal).code,"PLAY_LOCAL_TIMEOUT");
});
test("deadline releases caller but retains pending SDK slot until it settles",async()=>{
 const call=createDeadlineCall(),c=new AbortController();
 let resolve,started;const begin=new Promise(r=>{started=r;});
 const operation=call(()=>{started();return new Promise(r=>{resolve=r;});},c.signal);
 await begin;c.abort();await assert.rejects(operation,{code:"PLAY_LOCAL_TIMEOUT"});
 await assert.rejects(call(()=>42,new AbortController().signal),{code:"PLAY_BUSY"});
 resolve(1);await new Promise(r=>setImmediate(r));
 assert.equal(await call(()=>42,new AbortController().signal),42);
});
test("deadline call propagates failure without retry and permits next independent call",async()=>{
 const call=createDeadlineCall(),signal=new AbortController().signal;let attempts=0;
 await assert.rejects(call(()=>{attempts++;throw Error("fixture");},signal),/fixture/);
 assert.equal(attempts,1);assert.equal(await call(()=>42,signal),42);
});
test("bounded reader accepts a complete small payload and rejects malformed lengths",async()=>{
 assert.deepEqual(await boundedAudio(new Response(Buffer.from("fixture"))),Buffer.from("fixture"));
 await assert.rejects(boundedAudio(new Response("x",{headers:{"content-length":"12"}})),{code:"PLAY_MP3_INVALID"});
 await assert.rejects(boundedAudio(new Response("x",{headers:{"content-length":String(12*1024*1024)}})),{code:"PLAY_MP3_TOO_LARGE"});
});
test("bounded reader cancels streams that exceed the memory budget without Content-Length",async()=>{
 let cancelled=false;
 const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(6*1024*1024));},cancel(){cancelled=true;}});
 await assert.rejects(boundedAudio(new Response(stream)),{code:"PLAY_MP3_TOO_LARGE"});
 assert.equal(cancelled,true);
});
test("FFprobe verifies actual synthetic MP3 and rejects non-audio bytes",async t=>{
 const {spawnSync,execFileSync}=require("node:child_process");
 if(["ffmpeg","ffprobe"].some(bin=>spawnSync(bin,["-version"],{timeout:5000}).status!==0))return t.skip("local media binaries unavailable");
 const audio=execFileSync("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","sine=frequency=440:duration=1","-c:a","libmp3lame","-f","mp3","pipe:1"],{timeout:15000,maxBuffer:1024*1024});
 await verifyMp3(audio,AbortSignal.timeout(10000));
 await assert.rejects(verifyMp3(Buffer.from("not an MP3"),AbortSignal.timeout(10000)),{code:"PLAY_MP3_INVALID"});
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
