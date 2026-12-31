"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {normalizeBtchMetadata,createApprovedMedia}=require("../src/utils/runnerBtchMediaContract");
const {createFlow}=require("../src/utils/runnerMediaFlow");
const fixture={id:"original-tone",duration_ms:2000,downloadAndRedistribute:true,metadata:{status:true,title:"Original test tone",author:"Fixture",mp3:"https://example.invalid/untrusted",mp4:"https://example.invalid/untrusted"}};
test("normalizes BTCH response without retaining provider download links",()=>{
 assert.deepEqual(normalizeBtchMetadata(fixture.metadata),{title:"Original test tone",artist:"Fixture"});
 assert.throws(()=>normalizeBtchMetadata({status:false,message:"private detail"}),{code:"PLAY_PROVIDER_REFUSED"});
});
test("only approved assets are eligible and arbitrary links never reach reader",async()=>{
 let reads=0;
 assert.throws(()=>createApprovedMedia({catalog:[{...fixture,downloadAndRedistribute:false}],readApprovedAudio:async()=>{}}),{code:"PLAY_API_CONFIG_INVALID"});
 const media=createApprovedMedia({catalog:[fixture],readApprovedAudio:async()=>{reads++;return Buffer.from("OggSfixture");}});
 assert.deepEqual(await media.searchTracks("unknown"),[]);
 await assert.rejects(media.downloadTrack("https://example.invalid/file"),{code:"PLAY_INVALID_VIDEO"});
 assert.equal(reads,0);
});
test("existing menu flow handles approved original asset and preserves actual Opus MIME",async()=>{
 const media=createApprovedMedia({catalog:[fixture],readApprovedAudio:async id=>{assert.equal(id,fixture.id);return Buffer.from("OggSfixture");}});
 const flow=createFlow(media),ctx={chat:"fixture-chat",sender:"fixture-owner",sock:{},sessionId:"fixture-session",prefix:"7",args:["Original"],replyNYX:async()=>{},message:{}};
 let token;const sent=[];
 const render=async(_,track,types,t)=>{assert.equal(track.videoLink,null);assert.deepEqual(types,["audio","document"]);token=t;};
 const send=async(_,__,payload)=>sent.push(payload);
 await flow.search(ctx,render);await flow.choose({...ctx,args:["audio",token]},send);
 await flow.search(ctx,render);await flow.choose({...ctx,args:["document",token]},send);
 assert.equal(sent.length,2);
 assert.equal(sent[0].mimetype,"audio/ogg; codecs=opus");
 assert.equal(sent[1].mimetype,"audio/ogg; codecs=opus");
 assert.equal(sent[1].fileName,"original-tone.ogg");
});

test("dynamic catalog does not require a static allowlist and checks current availability at delivery",async()=>{
 const {createCatalogMedia}=require("../src/utils/runnerBtchMediaContract");
 let approved=true,reads=0;
 const media=createCatalogMedia({
 searchCatalog:async q=>{assert.equal(q,"Original");return [{...fixture,id:"new-track"},fixture,{...fixture,id:"unavailable",downloadAndRedistribute:false}];},
 lookupAsset:async id=>({...fixture,id,downloadAndRedistribute:approved}),
 readApprovedAudio:async()=>{reads++;return Buffer.from("OggSfixture");}
 });
 const results=await media.searchTracks("Original");
 assert.deepEqual(results.map(t=>t.videoId),["new-track",fixture.id]);
 assert.equal((await media.downloadTrack(results[0].link)).fileName,"new-track.ogg");
 approved=false;
 await assert.rejects(media.downloadTrack(results[0].link),{code:"PLAY_INVALID_VIDEO"});
 assert.equal(reads,1);
});
