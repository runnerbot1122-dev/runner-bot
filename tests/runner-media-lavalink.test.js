"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const {createLavalinkMedia}=require("../src/utils/runnerLavalinkMedia");
const {createFlow}=require("../src/utils/runnerMediaFlow");
const id="abcdefghijk", link="https://www.youtube.com/watch?v="+id;
const info={identifier:id,sourceName:"youtube",title:"Fixture",author:"Fixture",length:1000,isStream:false};
const fixture={info};
const env={LAVALINK_PASSWORD:"fixture-password"};
function setup(overrides={}) {
  const calls=[];
  const media=createLavalinkMedia({env,nodeFactory:()=>({rawRequest:async(p,modify)=>{
    const options={};modify(options);calls.push(p);assert.equal(options.redirect,"error");
    return {response:Response.json({loadType:"search",data:[fixture]})};
  }}),fetcher:async(url,options)=>{
    calls.push(url);assert.equal(options.headers.Authorization,env.LAVALINK_PASSWORD);
    return new Response(Buffer.from("fixture"),{headers:{"content-type":"audio/webm"}});
  },convert:async(input,output)=>{assert.equal(await fs.readFile(input,"utf8"),"fixture");await fs.writeFile(output,"OggSfixture");},...overrides});
  return {media,calls};
}
test("search uses Lavalink REST and normalizes the first track",async()=>{
  const {media,calls}=setup();const tracks=await media.searchTracks("one & two");
  assert.equal(tracks[0].link,link);assert.equal(tracks[0].duration_ms,1000);
  assert.equal(calls[0],"/loadtracks?identifier=ytsearch%3Aone%20%26%20two");
});
test("stream downloads locally and returns Opus payload",async()=>{
  const {media,calls}=setup();const r=await media.downloadTrack(link);
  assert.equal(r.format,"ogg");assert.equal(r.mimetype,"audio/ogg; codecs=opus");
  assert.equal(r.buffer.toString(),"OggSfixture");assert.equal(calls[1],"http://127.0.0.1:2333/youtube/stream/"+id);
});
test("stream denial is not retried",async()=>{
  let attempts=0;const {media}=setup({fetcher:async()=>{attempts++;return new Response("denied",{status:403});}});
  await assert.rejects(media.downloadTrack(link),{code:"PLAY_LAVALINK_STREAM",status:403});assert.equal(attempts,1);
});
test("invalid configuration and non-YouTube link fail closed",async()=>{
  const {media}=setup({env:{}});await assert.rejects(media.searchTracks("fixture"),{code:"PLAY_LAVALINK_CONFIG"});
  await assert.rejects(media.downloadTrack("https://example.invalid/file"),{code:"PLAY_INVALID_VIDEO"});
});
test("queue serializes selected audio and document and preserves Opus MIME",async()=>{
  const {media}=setup(), sent=[], menus=[];
  let unblock;const barrier=new Promise(r=>unblock=r);let count=0;
  const flow=createFlow({queueLimit:2,searchTracks:media.searchTracks,
    downloadTrack:async link=>{count++;if(count===1)await barrier;return media.downloadTrack(link);}});
  const ctx={chat:"chat",sender:"user",sock:{},sessionId:"session",args:["fixture"],prefix:"7",replyNYX:async()=>{},message:{}};
  const render=async(_,__,___,token)=>menus.push(token);
  const send=async(_,__,p)=>{if(p.audio||p.document)sent.push(p);};
  await flow.search(ctx,render);await flow.search(ctx,render);
  const a=flow.choose({...ctx,args:["audio",menus[0]]},send);
  const b=flow.choose({...ctx,args:["document",menus[1]]},send);
  await new Promise(r=>setImmediate(r));assert.equal(count,1);
  unblock();await Promise.all([a,b]);
  assert.equal(count,2);assert.equal(sent.length,2);
  assert.equal(sent[0].mimetype,"audio/ogg; codecs=opus");assert.equal(sent[0].ptt,false);
  assert.equal(sent[1].mimetype,"audio/ogg; codecs=opus");assert.match(sent[1].fileName,/\.ogg$/);
});

test("direct lookup denial is classified without fetching stream",async()=>{
  let downloads=0;
  const {media}=setup({nodeFactory:()=>({rawRequest:async()=>({response:Response.json({loadType:"error",data:{message:"Sign in to confirm you're not a bot",cause:"private fixture detail"}})})}),fetcher:async()=>{downloads++;throw Error("unexpected");}});
  await assert.rejects(media.downloadTrack(link),e=>e.code==="PLAY_LAVALINK_SEARCH"&&e.localPhase==="metadata"&&e.lookupType==="direct"&&e.loadType==="error"&&e.providerCode==="BOT_CHECK"&&!e.message.includes("private fixture detail"));
  assert.equal(downloads,0);
});
test("direct lookup HTTP failure preserves status",async()=>{
  const {media}=setup({nodeFactory:()=>({rawRequest:async()=>({response:new Response("failure",{status:503})})})});
  await assert.rejects(media.downloadTrack(link),{code:"PLAY_LAVALINK_SEARCH",status:503,localPhase:"metadata",lookupType:"direct"});
});

test("generic class-not-found exception is not confused with a missing video",async()=>{
 const {media}=setup({nodeFactory:()=>({rawRequest:async()=>({response:Response.json({loadType:"error",data:{message:"This video cannot be loaded.",severity:"FAULT",cause:"Class not found: fixture"}})})})});
 await assert.rejects(media.downloadTrack(link),e=>e.providerCode==="UNKNOWN"&&e.providerSeverity==="FAULT"&&e.providerMessage==="VIDEO_CANNOT_BE_LOADED"&&e.providerCause==="OTHER");
});
test("player configuration failure is distinct from missing video",async()=>{
 const {media}=setup({nodeFactory:()=>({rawRequest:async()=>({response:Response.json({loadType:"error",data:{message:"Video player configuration error",severity:"SUSPICIOUS"}})})})});
 await assert.rejects(media.downloadTrack(link),{providerCode:"PLAYER_CONFIG_ERROR",providerSeverity:"SUSPICIOUS",providerMessage:"PLAYER_CONFIG_ERROR"});
});

test("remote cleartext credentials are rejected before any request",async()=>{
 let calls=0;
 const {media}=setup({env:{...env,LAVALINK_HOST:"audio.example.invalid"},nodeFactory:()=>{calls++;throw Error("unexpected");}});
 await assert.rejects(media.searchTracks("fixture"),{code:"PLAY_LAVALINK_CONFIG"});assert.equal(calls,0);
});
test("TLS remote stream uses configured server, never YouTube",async()=>{
 const {media,calls}=setup({env:{...env,LAVALINK_HOST:"audio.example.invalid",LAVALINK_SECURE:"true"}});
 await media.downloadTrack(link);
 assert.equal(calls[1],"https://audio.example.invalid:443/youtube/stream/"+id);
});
test("optional websocket requires explicit client identity",async()=>{
 const {media}=setup({env:{...env,LAVALINK_WEBSOCKET:"true"}});
 await assert.rejects(media.searchTracks("fixture"),{code:"PLAY_LAVALINK_CONFIG"});
});
test("production authorization is exact and prevents delivery of non-approved results",async()=>{
 const {allowedLavalinkTrack}=require("../src/utils/runnerMediaFlow");
 assert.equal(allowedLavalinkTrack(link,{PLAY_AUTHORIZED_IDS:id}),true);
 assert.equal(allowedLavalinkTrack(link,{}),false);
 assert.equal(allowedLavalinkTrack("https://example.invalid/watch?v="+id,{PLAY_AUTHORIZED_IDS:id}),false);
 let downloads=0, rendered=0;
 const ctx={chat:"chat",sender:"user",sock:{},sessionId:"session",args:["fixture"],prefix:"7",replyNYX:async()=>{}};
 const flow=createFlow({searchTracks:async()=>[{videoId:id,link,title:"fixture"}],authorizeTrack:()=>false,
 downloadTrack:async()=>{downloads++;throw Error("unexpected");}});
 await flow.search(ctx,async()=>{rendered++;});
 assert.equal(rendered,0);assert.equal(downloads,0);
});
