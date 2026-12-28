"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
// Historical flow contract; the current production route has a separate test suite.
const {createFlow}=require("./fixtures/runner-media-flow-legacy.cjs");
const link="https://www.youtube.com/watch?v=abcdefghijk";
const first={title:"Original fixture",artist:"Fixture",link,duration_ms:1000};
function setup(overrides={}){
 const replies=[],logs=[],sends=[];
 const ctx={chat:"chat",sender:"owner",sock:{},sessionId:"s",args:["fixture"],prefix:"7",replyNYX:async t=>replies.push(t)};
 const flow=createFlow({directYtdlpEnabled:true,externalAudioEnabled:true,onDemandEnabled:true,clientFactory:()=>assert.fail("must not call media engine"),searchDirect:async()=>first,authorizeExternal:()=>true,downloadExternal:async()=>({buffer:Buffer.from("fixture"),format:"mp3",mimetype:"audio/mpeg"}),logger:{warn:m=>logs.push(m)},...overrides});
 return {flow,ctx,replies,logs,sends};
}
test("direct yt-dlp route bypasses catalog and preserves menu and document delivery",async()=>{
 const {flow,ctx,sends}=setup();let token;
 await flow.search(ctx,async(_,track,types,t)=>{assert.equal(track.externalLink,link);assert.deepEqual(types,["audio","document"]);token=t;});
 await flow.choose({...ctx,args:["document",token]},async(_,__,payload)=>sends.push(payload));
 assert.equal(sends.length,1);assert.deepEqual(sends[0].document,Buffer.from("fixture"));
});
test("direct route retains preview for media not approved for delivery",async()=>{
 const {flow,ctx,replies,logs}=setup({authorizeExternal:()=>false,downloadExternal:()=>assert.fail("must not download")});
 await flow.search(ctx,()=>assert.fail("must not render menu"));
 assert.match(replies[0],/https:\/\/www\.youtube\.com/);assert.match(logs[0],/UNAPPROVED_VIDEO/);
});
test("direct route respects disabled config and logs sanitized failure codes",async()=>{
 const a=setup({externalAudioEnabled:false,searchDirect:()=>assert.fail("must not search")});
 await a.flow.search(a.ctx,()=>assert.fail("must not render"));
 assert.match(a.logs[0],/EXTERNAL_AUDIO_DISABLED/);
 const b=setup({searchDirect:()=>{throw Object.assign(Error("private token"),{code:"TEST_ERROR"})}});
 await b.flow.search(b.ctx,()=>assert.fail("must not render"));
 assert.match(b.logs[0],/TEST_ERROR/);assert.doesNotMatch(b.logs[0],/private token/);
});
