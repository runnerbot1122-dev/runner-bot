"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const http=require("node:http");
const {createHash}=require("node:crypto");
const {createClient}=require("../src/utils/runnerMediaClient");
// Historical flow contract; the current production route has a separate test suite.
const {createFlow}=require("./fixtures/runner-media-flow-legacy.cjs");
const id="local-library:"+"a".repeat(64);
const jid="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const key="fixture-only-"+"x".repeat(32);
const bytes=Buffer.from("synthetic fixture");
const sha=createHash("sha256").update(bytes).digest("hex");
const track={id,title:"Runner Test",artist:"Fixture",formats:["mp3"],duration_ms:3000};
async function server(t,opts={}){
 let posts=0,polls=0;const paths=[];
 const s=http.createServer(async(req,res)=>{
   paths.push(req.url);
   assert.equal(req.headers["x-api-key"],key);
   const json=(status,obj)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(obj));};
   if(req.url==="/v1/library/resolve"){
     assert.equal(req.method,"POST");
     let raw="";for await(const chunk of req)raw+=chunk;
     assert.deepEqual(JSON.parse(raw),{q:"song"});
     return json(opts.resolveStatus||200,{results:opts.acquired?[track]:[],reason:"NO_MATCH"});
   }
   if(req.url==="/v1/library/external"){
     assert.equal(req.method,"POST");
     let raw="";for await(const chunk of req)raw+=chunk;
     assert.deepEqual(JSON.parse(raw),{videoId:"abcdefghijk"});
     return json(opts.externalStatus||200,{results:opts.reviewed?[track]:[],...(opts.unmapped?{reason:"UNMAPPED_VIDEO"}:{})});
   }
   if(req.url.startsWith("/v1/library?"))return json(200,{results:opts.empty?[]:[track]});
   if(req.url.startsWith("/v1/catalog/youtube?"))return json(opts.youtubeStatus||200,{source:"YouTube",results:opts.youtubeResults||[]});
   if(req.url.startsWith("/v1/search?"))return json(200,{results:[{title:"Metadata"}]});
   if(req.url==="/v1/media/jobs/library"){
     posts++;let body="";for await(const c of req)body+=c;
     assert.deepEqual(JSON.parse(body),{trackId:id,format:"mp3"});
     return json(opts.postStatus||202,{job:{id:jid,format:"mp3",state:opts.cached?"completed":"queued",...(opts.cached?{result:{available:true}}:{})}});
   }
   if(req.url==="/v1/media/jobs/"+jid){
     polls++;return json(200,{job:{id:jid,format:"mp3",state:opts.pending?"processing":"completed",result:{available:true}}});
   }
   if(req.url.endsWith("/download")){
     if(opts.redirect){res.writeHead(302,{location:"http://127.0.0.1:1"});return res.end();}
     res.writeHead(200,{"content-type":opts.mime||"audio/mpeg","content-length":bytes.length,"x-content-sha256":opts.badHash?"0".repeat(64):sha});return res.end(bytes);
   }
   json(404,{});
 });
 await new Promise(r=>s.listen(0,"127.0.0.1",r));
 t.after(()=>new Promise(r=>s.close(r)));
 return {client:createClient({url:"http://127.0.0.1:"+s.address().port,key,delay:async()=>{},maxBytes:opts.maxBytes||50*1024*1024}),counts:()=>({posts,polls}),paths};
}
test("HTTP search, enqueue, poll, download and checksum",async t=>{
 const f=await server(t);assert.deepEqual(await f.client.search("Runner Test"),[track]);
 const out=await f.client.convert(id,"mp3");assert.deepEqual(out.buffer,bytes);assert.equal(out.mimetype,"audio/mpeg");
 assert.deepEqual(f.counts(),{posts:1,polls:1});
});
for(const [name,opts,code] of [
 ["hash mismatch",{badHash:true},"INTEGRITY"],["wrong MIME",{mime:"text/html"},"INTEGRITY"],
 ["size limit",{maxBytes:5},"SIZE"],["redirect",{redirect:true},"NETWORK_OR_RESPONSE"],
 ["pending limit",{pending:true},"PENDING"],["authorization failure",{postStatus:403},"HTTP_403"],
 ["rate limited",{postStatus:429},"HTTP_429"]
])test(name,async t=>{const f=await server(t,opts);await assert.rejects(f.client.convert(id,"mp3"),{code});assert.equal(f.counts().posts,1);if(opts.pending)assert.equal(f.counts().polls,5);});
test("rejects public URL and invalid local ID",async()=>{
 assert.throws(()=>createClient({url:"https://example.org",key}),{code:"CONFIG"});
 const c=createClient({url:"http://127.0.0.1:1",key});
 await assert.rejects(c.convert("https://example.org/file","mp3"),{code:"QUERY"});
});
test("menu token is scoped, one-use, format restricted and expires",async()=>{
 let clock=1,token,sent=0,converted=0;const messages=[];const sock={};
 const ctx={chat:"chat",sender:"user",sock,sessionId:"s",prefix:"7",args:["Runner"],message:{},replyNYX:async text=>messages.push(text)};
 const flow=createFlow({now:()=>clock,ttlMs:100,clientFactory:()=>({search:async()=>[track],convert:async()=>{converted++;return {buffer:bytes,format:"mp3",mimetype:"audio/mpeg"};}})});
 const render=async(_,tr,types,t)=>{assert.deepEqual(types,["audio","document"]);token=t;};
 const send=async(_,chat,p)=>{assert.equal(chat,"chat");assert.deepEqual(p.document,bytes);sent++;};
 await flow.search(ctx,render);
 const pick={...ctx,args:["document",token]};
 await flow.choose({...pick,sender:"other"},send);
 await flow.choose({...pick,chat:"other"},send);
 await flow.choose({...pick,sock:{}},send);
 await flow.choose({...pick,args:["video",token]},send);
 await flow.choose(pick,send);await flow.choose(pick,send);
 assert.equal(sent,1);assert.equal(converted,1);
 await flow.search(ctx,render);clock=200;
 await flow.choose({...ctx,args:["document",token]},send);assert.equal(sent,1);
});
test("metadata fallback never creates a job",async()=>{
 const messages=[];const flow=createFlow({clientFactory:()=>({search:async()=>[],metadata:async()=>[{title:"Only metadata"}]})});
 await flow.search({chat:"c",sender:"s",sock:{},args:["x"],replyNYX:async text=>messages.push(text)},()=>assert.fail("must not render"));
 assert.match(messages[0],/Nenhum arquivo autorizado/);assert.match(messages[0],/Only metadata/);
});
test("concurrent duplicate click does not create a second job",async()=>{
 let token,calls=0,release;const wait=new Promise(r=>release=r);
 const ctx={chat:"c",sender:"s",sock:{},args:["x"],replyNYX:async()=>{}};
 const flow=createFlow({clientFactory:()=>({search:async()=>[track],convert:async()=>{calls++;await wait;return {buffer:bytes,mimetype:"audio/mpeg",format:"mp3"};}})});
 await flow.search(ctx,async(_,tr,types,t)=>{token=t;});
 const pick={...ctx,args:["audio",token]},send=async()=>{};
 const first=flow.choose(pick,send);await flow.choose(pick,send);release();await first;assert.equal(calls,1);
});

test("video menu offers MP4 and sends the authorized video payload",async()=>{
 let token;let sent=0;
 const videoTrack={...track,formats:["mp3","mp4"]};
 const ctx={chat:"c",sender:"s",sock:{},args:["video"],replyNYX:async()=>{}};
 const flow=createFlow({clientFactory:()=>({search:async()=>[videoTrack],convert:async(trackId,format)=>{assert.equal(trackId,id);assert.equal(format,"mp4");return {buffer:bytes,format:"mp4",mimetype:"video/mp4"};}})});
 await flow.search(ctx,async(_,tr,types,t)=>{assert.deepEqual(types,["audio","document","video"]);token=t;});
 await flow.choose({...ctx,args:["video",token]},async(sock,chat,payload)=>{assert.deepEqual(payload.video,bytes);assert.equal(payload.mimetype,"video/mp4");assert.equal(payload.fileName,"Runner Test.mp4");sent++;});
 assert.equal(sent,1);
});

const externalTrack={id:"youtube:video:abcdefghijk",title:"Fixture external",channel:"Fixture channel",source:"YouTube",external_url:"https://www.youtube.com/watch?v=abcdefghijk",delivery_available:false};
test("external discovery shows first official result, never creates a media job",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack]});
 const messages=[];const ctx={chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>messages.push(text)};
 const flow=createFlow({clientFactory:()=>f.client,externalAudioEnabled:true});
 await flow.search(ctx,()=>assert.fail("must not render format menu"));
 assert.match(messages[0],/YouTube/);assert.match(messages[0],/Fixture external/);assert.match(messages[0],/não está disponível/);
 assert.ok(messages[0].includes(externalTrack.external_url));
 assert.equal(f.counts().posts,0);assert.equal(f.paths.length,3);assert.equal(f.paths[2],"/v1/library/external");assert.match(f.paths[1],/\/v1\/catalog\/youtube\?.*limit=1/);
});
test("an unmapped video reports disabled ytmp3 and retains the first link",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack],unmapped:true});
 const replies=[];
 const ctx={chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>replies.push(text)};
 const flow=createFlow({clientFactory:()=>f.client,externalAudioEnabled:false});
 await flow.search(ctx,()=>assert.fail("must not offer an unavailable download"));
 assert.equal(replies.length,1);
 assert.ok(replies[0].includes(externalTrack.external_url));
 assert.match(replies[0],/áudio externo está desativado/);
 assert.equal(f.counts().posts,0);
});
test("unconfigured YouTube falls back to MusicBrainz metadata",async t=>{
 const f=await server(t,{empty:true,youtubeStatus:503});
 const messages=[];const flow=createFlow({clientFactory:()=>f.client});
 await flow.search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>messages.push(text)},()=>assert.fail("must not render"));
 assert.match(messages[0],/Metadata/);assert.equal(f.counts().posts,0);
 assert.equal(f.paths.length,3);assert.match(f.paths[2],/\/v1\/search/);
});
test("local result does not consume external search quota",async t=>{
 const f=await server(t);let rendered=0;
 await createFlow({clientFactory:()=>f.client}).search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async()=>{}},async(_,tr)=>{assert.equal(tr.id,id);rendered++;});
 assert.equal(rendered,1);assert.equal(f.paths.length,1);
});
test("rejects mismatched catalog links and never treats external ID as deliverable",async t=>{
 const f=await server(t,{youtubeResults:[{...externalTrack,external_url:"https://example.org"}]});
 await assert.rejects(f.client.youtubeMetadata("song"),{code:"RESPONSE"});
 await assert.rejects(f.client.convert(externalTrack.id,"mp3"),{code:"QUERY"});
 assert.equal(f.counts().posts,0);
});
test("completed cache hit skips all polling and verifies download",async t=>{
 const f=await server(t,{cached:true});const result=await f.client.convert(id,"mp3");
 assert.deepEqual(result.buffer,bytes);assert.deepEqual(f.counts(),{posts:1,polls:0});
});

test("first external recording resolves to a library job and sends its audio",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack],reviewed:true});
 const flow=createFlow({clientFactory:()=>f.client});
 const ctx={chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async()=>{}};
 let token,payload;
 await flow.search(ctx,async(_,item,types,value)=>{
   assert.equal(item.id,id);assert.ok(types.includes("audio"));token=value;
 });
 await flow.choose({...ctx,args:["audio",token]},async(_,chat,sent)=>{payload=sent;});
 assert.deepEqual(payload.audio,bytes);
 assert.deepEqual(f.counts(),{posts:1,polls:1});
});

for(const type of ["audio","document"])test("ytmp3 uses the first unmapped result on "+type+" selection",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack],unmapped:true});
 let token,calls=0,sent;
 const flow=createFlow({clientFactory:()=>f.client,externalAudioEnabled:true,authorizeExternal:link=>link===externalTrack.external_url,downloadExternal:async link=>{
   assert.equal(link,externalTrack.external_url);calls++;
   return {buffer:bytes,mimetype:"audio/mpeg",format:"mp3"};
 }});
 const ctx={chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async()=>{}};
 await flow.search(ctx,async(_,track,types,t)=>{assert.deepEqual(types,["audio","document"]);token=t;});
 assert.equal(calls,0);
 const pick={...ctx,args:[type,token]};
 await flow.choose(pick,async(_,chat,p)=>{sent=p;});
 await flow.choose(pick,()=>assert.fail("duplicate send"));
 assert.equal(calls,1);assert.deepEqual(sent[type],bytes);
});


test("unapproved external result retains its first link without exposing download buttons",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack],unmapped:true});
 const replies=[];const ctx={chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>replies.push(text)};
 const flow=createFlow({clientFactory:()=>f.client,externalAudioEnabled:true,authorizeExternal:()=>false,downloadExternal:()=>assert.fail("must not download")});
 await flow.search(ctx,()=>assert.fail("must not render"));
 assert.match(replies[0],/não possui autorização/);assert.ok(replies[0].includes(externalTrack.external_url));
 assert.equal(f.counts().posts,0);
});
test("external authorization revoked before a button click prevents download",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack],unmapped:true});
 let allowed=true,token;const replies=[];
 const ctx={chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>replies.push(text)};
 const flow=createFlow({clientFactory:()=>f.client,externalAudioEnabled:true,authorizeExternal:()=>allowed,downloadExternal:()=>assert.fail("must not download")});
 await flow.search(ctx,async(_,track,types,t)=>{token=t;});
 assert.ok(token);allowed=false;
 await flow.choose({...ctx,args:["audio",token]},()=>assert.fail("must not send"));
 assert.match(replies.at(-1),/sem autorização/);
});

test("on-demand play resolves one track and sends verified MP3 as document",async t=>{
 const f=await server(t,{empty:true,acquired:true});
 const messages=[];const ctx={chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>messages.push(text)};
 const flow=createFlow({clientFactory:()=>f.client,onDemandEnabled:true,externalAudioEnabled:false});
 let token,payload;
 await flow.search(ctx,async(_,item,types,value,count)=>{
   assert.equal(item.id,id);assert.deepEqual(types,["audio","document"]);assert.equal(count,1);token=value;
 });
 assert.ok(token);
 assert.deepEqual(f.paths,["/v1/catalog/youtube?q=song&limit=1","/v1/library?q=song","/v1/library/resolve"]);
 await flow.choose({...ctx,args:["document",token]},async(_,chat,sent)=>{payload=sent;});
 assert.deepEqual(payload.document,bytes);assert.equal(payload.mimetype,"audio/mpeg");assert.equal(payload.fileName,"Runner Test.mp3");
 assert.deepEqual(f.counts(),{posts:1,polls:1});
});
test("on-demand cache hit after catalogue miss avoids acquisition",async t=>{
 const f=await server(t);let count=0;
 await createFlow({clientFactory:()=>f.client,onDemandEnabled:true}).search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async()=>{}},async()=>{count++;});
 assert.equal(count,1);assert.deepEqual(f.paths,["/v1/catalog/youtube?q=song&limit=1","/v1/library?q=song"]);
});
test("on-demand unavailable does not retry POST or create a conversion job",async t=>{
 const f=await server(t,{empty:true,resolveStatus:503});
 const messages=[];
 await createFlow({clientFactory:()=>f.client,onDemandEnabled:true}).search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>messages.push(text)},()=>assert.fail("must not render"));
 assert.equal(f.paths.length,4);
 assert.deepEqual(f.paths.slice(0,3),["/v1/catalog/youtube?q=song&limit=1","/v1/library?q=song","/v1/library/resolve"]);assert.ok(f.paths[3].startsWith("/v1/search?"));
 assert.equal(f.counts().posts,0);assert.match(messages.at(-1),/temporariamente indisponível/);
});
test("on-demand no-match retains metadata fallback",async t=>{
 const f=await server(t,{empty:true,youtubeStatus:503});
 const messages=[];
 await createFlow({clientFactory:()=>f.client,onDemandEnabled:true}).search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>messages.push(text)},()=>assert.fail("must not render"));
 assert.match(messages.at(-1),/Metadata/);
 assert.equal(f.paths[2],"/v1/library/resolve");assert.equal(f.counts().posts,0);
});

test("on-demand mode excludes the legacy download API",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack],unmapped:true});
 const messages=[];
 await createFlow({clientFactory:()=>f.client,onDemandEnabled:true,externalAudioEnabled:true,authorizeExternal:()=>true,downloadExternal:async()=>assert.fail("legacy download")}).search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>messages.push(text)},()=>assert.fail("must not render"));
 assert.match(messages.at(-1),/Áudio indisponível para envio/);
 assert.ok(messages.at(-1).includes(externalTrack.external_url));
 assert.equal(f.counts().posts,0);
});
test("on-demand outage retains catalog link without retrying acquisition",async t=>{
 const f=await server(t,{empty:true,externalStatus:503,youtubeResults:[externalTrack]});
 const messages=[];
 await createFlow({clientFactory:()=>f.client,onDemandEnabled:true}).search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>messages.push(text)},()=>assert.fail("must not render"));
 assert.match(messages.at(-1),/temporariamente indisponível/);
 assert.ok(messages.at(-1).includes(externalTrack.external_url));
 assert.deepEqual(f.paths,["/v1/catalog/youtube?q=song&limit=1","/v1/library/external"]);assert.equal(f.counts().posts,0);
});

test("metadata-only preview keeps original video link and never creates a download menu",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack],unmapped:true});
 const replies=[],previews=[];
 const ctx={chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>replies.push(text)};
 await createFlow({clientFactory:()=>f.client,onDemandEnabled:true,externalAudioEnabled:false}).search(ctx,()=>assert.fail("no download menu"),async(_,item,caption)=>{
   previews.push(item);
   assert.equal(item.link,externalTrack.external_url);
   assert.ok(caption.includes(item.link));
   assert.match(caption,/Áudio indisponível para envio/);
   return true;
 });
 assert.equal(previews.length,1);assert.equal(replies.length,1);
 assert.equal(f.counts().posts,0);
});
test("missing preview image falls back to the same metadata text",async t=>{
 const f=await server(t,{empty:true,youtubeResults:[externalTrack],unmapped:true});
 const replies=[];
 await createFlow({clientFactory:()=>f.client,onDemandEnabled:true,externalAudioEnabled:false}).search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>replies.push(text)},()=>assert.fail("no download menu"),async()=>false);
 assert.equal(replies.length,2);assert.ok(replies.at(-1).includes(externalTrack.external_url));
 assert.equal(f.counts().posts,0);
});

test("first catalogue result takes priority over unrelated cached audio",async t=>{
 const f=await server(t,{youtubeResults:[externalTrack],unmapped:true});
 const replies=[];
 await createFlow({clientFactory:()=>f.client,onDemandEnabled:true}).search({chat:"c",sender:"s",sock:{},args:["song"],replyNYX:async text=>replies.push(text)},()=>assert.fail("must not send unrelated audio"));
 assert.deepEqual(f.paths,["/v1/catalog/youtube?q=song&limit=1","/v1/library/external"]);
 assert.ok(replies.at(-1).includes(externalTrack.external_url));assert.equal(f.counts().posts,0);
});
