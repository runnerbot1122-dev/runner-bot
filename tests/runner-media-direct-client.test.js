"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {createClient}=require("../src/utils/runnerMediaClient");
const {createFlow}=require("../src/utils/runnerMediaFlow");
const id="abcdefghijk";
const endpoint="https://media-test.up.railway.app";
const key="test-only-key-".repeat(3);
const bytes=Buffer.from("synthetic audio fixture");
const sha=createHash("sha256").update(bytes).digest("hex");
function metadata(){
 return {source:"YouTube",results:[{id:"youtube:video:"+id,source:"YouTube",title:"Original test recording",channel:"Fixture",duration_ms:1200,external_url:"https://www.youtube.com/watch?v="+id,delivery_available:false}]};
}
test("HTTPS client selects metadata and validates API audio integrity",async()=>{
 const calls=[];
 const client=createClient({url:endpoint,key,fetchImpl:async(url,options)=>{
   calls.push({url,options});
   if(url.includes("/catalog/youtube?"))return new Response(JSON.stringify(metadata()),{headers:{"content-type":"application/json"}});
   return new Response(bytes,{headers:{"content-type":"audio/mpeg","x-content-sha256":sha,"content-length":String(bytes.length)}});
 }});
 const [track]=await client.youtubeMetadata("test");
 assert.equal(track.id,id);
 assert.equal(track.duration_ms,1200);
 const result=await client.downloadAudio(track.id);
 assert.deepEqual(result.buffer,bytes);
 assert.equal(result.mimetype,"audio/mpeg");
 assert.equal(calls[1].url,endpoint+"/v1/media/audio");
 assert.deepEqual(JSON.parse(calls[1].options.body),{videoId:id});
 assert.equal(calls[1].options.headers["x-api-key"],key);
 assert.equal(calls[1].options.redirect,"error");
});
test("client rejects wrong hash and non-HTTPS external host",async()=>{
 assert.throws(()=>createClient({url:"http://media-test.up.railway.app",key}),{code:"CONFIG"});
 const client=createClient({url:endpoint,key,fetchImpl:async()=>new Response(bytes,{headers:{"content-type":"audio/mpeg","x-content-sha256":"0".repeat(64)}})});
 await assert.rejects(client.downloadAudio(id),{code:"INTEGRITY"});
});
test("play renders audio and document, calls the API and preserves token ownership",async()=>{
 const requests=[],sent=[],replies=[];
 const ctx={args:["test"],chat:"test-chat",sender:"sender",sock:{},sessionId:"session",prefix:"/",replyNYX:async(text)=>replies.push(text)};
 const flow=createFlow({clientFactory:()=>({
   youtubeMetadata:async()=>[{id,title:"Original test recording",artist:"Fixture",duration_ms:1200,link:"https://www.youtube.com/watch?v="+id,thumbnail:"https://i.ytimg.com/vi/"+id+"/hqdefault.jpg"}],
   downloadAudio:async(value)=>{requests.push(value);return {buffer:bytes,format:"mp3",mimetype:"audio/mpeg"};}
 })});
 let token;
 await flow.search(ctx,async(_,track,types,t)=>{assert.deepEqual(types,["audio","document"]);assert.equal(track.id,id);token=t;});
 const send=async(sock,chat,payload)=>sent.push(payload);
 await flow.choose({...ctx,sender:"other",args:["audio",token]},send);
 assert.equal(requests.length,0);
 await flow.choose({...ctx,args:["audio",token]},send);
 assert.deepEqual(requests,[id]);
 assert.deepEqual(sent[0].audio,bytes);
 assert.equal(sent[0].mimetype,"audio/mpeg");
 await flow.choose({...ctx,args:["audio",token]},send);
 assert.equal(requests.length,1);
});
