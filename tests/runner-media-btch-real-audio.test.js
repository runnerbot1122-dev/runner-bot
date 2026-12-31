"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const {execFileSync}=require("node:child_process");
const {createVerifiedAudioReader}=require("../src/utils/runnerVerifiedAudio");
const {createBtchMedia}=require("../src/utils/runnerBtchProvider");
const {createProviderFlow}=require("../src/utils/runnerMediaFlow");
const asset={id:"original-tone",sourceUrl:"https://www.youtube.com/watch?v=abcdefghijk",duration_ms:2000,downloadAndRedistribute:true,metadata:{status:true,title:"Original tone",author:"Fixture"}};
const tone=()=>execFileSync("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","sine=frequency=440:sample_rate=48000:duration=2","-c:a","pcm_s16le","-f","wav","pipe:1"],{maxBuffer:1024*1024});
test("SDK fixture, actual FFmpeg/FFprobe conversion, and existing play audio/document flow",async()=>{
 const bytes=tone();let opens=0,calls=0;
 const readVerifiedAudio=createVerifiedAudioReader({openApprovedStream:async a=>{assert.equal(a.id,asset.id);assert.equal(a.durationMs,2000);opens++;return Readable.from([bytes]);}});
 const provider=createBtchMedia({sdk:{youtube:async()=>{calls++;return {...asset.metadata,mp3:"https://example.invalid/fixture"};}},searchCatalog:async()=>[asset],lookupAsset:async()=>asset,readVerifiedAudio});
 const flow=createProviderFlow(provider);
 const ctx={chat:"fixture@g.us",sender:"fixture-owner",sock:{},sessionId:"fixture",prefix:"7",args:["Original"],replyNYX:async()=>{},message:{}};
 let token;const sent=[];
 for(const type of ["audio","document"]){
  await flow.search(ctx,async(_,__,types,t)=>{assert.deepEqual(types,["audio","document"]);token=t;});
  await flow.choose({...ctx,args:[type,token]},async(_,__,p)=>sent.push(p));
 }
 assert.equal(opens,2);assert.equal(calls,2);assert.equal(sent.length,2);
 for(let i=0;i<2;i++){const p=sent[i],b=i===0?p.audio:p.document;assert.ok(Buffer.isBuffer(b));assert.equal(b.subarray(0,4).toString(),"OggS");assert.equal(p.mimetype,"audio/ogg; codecs=opus");}
});
test("rejects invalid media before conversion and rejects oversize input",async()=>{
 let conversions=0;
 const reader=createVerifiedAudioReader({openApprovedStream:async()=>Readable.from([Buffer.from("not audio")]),convert:async()=>{conversions++;}});
 await assert.rejects(reader({durationMs:2000}),{code:"PLAY_MP3_INVALID"});assert.equal(conversions,0);
 const bounded=createVerifiedAudioReader({maxInput:4,openApprovedStream:async()=>Readable.from([Buffer.alloc(5)])});
 await assert.rejects(bounded({durationMs:2000}),{code:"PLAY_INPUT_TOO_LARGE"});
});
test("rejects fake Ogg signature rather than trusting it as Opus",async()=>{
 const bytes=tone();
 const reader=createVerifiedAudioReader({openApprovedStream:async()=>Readable.from([bytes]),convert:async(_,output)=>require("node:fs/promises").writeFile(output,"OggSfake")});
 await assert.rejects(reader({durationMs:2000}),{code:"PLAY_MP3_INVALID"});
});
