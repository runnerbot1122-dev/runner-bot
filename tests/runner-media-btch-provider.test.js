"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createBtchMedia}=require("../src/utils/runnerBtchProvider");
const {createProviderFlow}=require("../src/utils/runnerMediaFlow");
const item={id:"original-fixture",sourceUrl:"https://www.youtube.com/watch?v=abcdefghijk",duration_ms:2000,downloadAndRedistribute:true,metadata:{status:true,title:"Original tone",author:"Fixture"}};
function setup(overrides={}){
 let calls=0,reads=0;
 const provider=createBtchMedia({
 sdk:{youtube:async url=>{calls++;assert.equal(url,item.sourceUrl);return {...item.metadata,mp3:"https://example.invalid/fixture"};}},
 searchCatalog:async()=>[item],lookupAsset:async()=>item,
 readVerifiedAudio:async args=>{reads++;assert.equal(args.mediaUrl,"https://example.invalid/fixture");assert.equal(args.durationMs,2000);return Buffer.from("OggSfixture");},
 ...overrides});
 return {provider,counts:()=>({calls,reads})};
}
test("BTCH SDK contract is invoked only when an eligible menu is selected",async()=>{
 const f=setup(),flow=createProviderFlow(f.provider);
 const ctx={chat:"fixture@g.us",sender:"fixture-owner",sock:{},sessionId:"fixture",prefix:"7",args:["original"],replyNYX:async()=>{},message:{}};
 let token;const sent=[];
 await flow.search(ctx,async(_,track,types,t)=>{assert.equal(track.title,item.metadata.title);assert.deepEqual(types,["audio","document"]);token=t;});
 assert.deepEqual(f.counts(),{calls:0,reads:0});
 await flow.choose({...ctx,args:["audio",token]},async(_,__,p)=>sent.push(p));
 assert.deepEqual(f.counts(),{calls:1,reads:1});
 assert.equal(sent[0].mimetype,"audio/ogg; codecs=opus");
});
test("denied SDK response does not call reader or fallback",async()=>{
 let calls=0;const f=setup({sdk:{youtube:async()=>{calls++;return {status:false};}}});
 const [t]=await f.provider.searchTracks("original");
 await assert.rejects(f.provider.downloadTrack(t.link),{code:"PLAY_PROVIDER_REFUSED"});
 assert.equal(calls,1);assert.equal(f.counts().reads,0);
});
test("revoked authorization prevents SDK call",async()=>{
 const f=setup({lookupAsset:async()=>({...item,downloadAndRedistribute:false})});
 const [t]=await f.provider.searchTracks("original");
 await assert.rejects(f.provider.downloadTrack(t.link),{code:"PLAY_INVALID_VIDEO"});
 assert.deepEqual(f.counts(),{calls:0,reads:0});
});
test("untrusted media URL is rejected before handing it to verified reader",async()=>{
 const f=setup({sdk:{youtube:async()=>({...item.metadata,mp3:"http://example.invalid/fixture"})}});
 const [t]=await f.provider.searchTracks("original");
 await assert.rejects(f.provider.downloadTrack(t.link),{code:"PLAY_NO_AUDIO"});
 assert.equal(f.counts().reads,0);
});
