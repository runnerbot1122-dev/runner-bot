"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createFlow}=require("../src/utils/runnerMediaFlow");
const track={videoId:"abcdefghijk",title:"Synthetic first result",artist:"Fixture",link:"https://www.youtube.com/watch?v=abcdefghijk",duration_ms:3000};
const second={...track,videoId:"12345678901",title:"Second result",link:"https://www.youtube.com/watch?v=12345678901"};
const bytes=Buffer.from("synthetic test payload");
function setup(overrides={}){
 const replies=[],calls=[],sent=[],logs=[];
 let clock=1,menu;
 const ctx={chat:"fixture-chat",sender:"fixture-owner",sock:{},sessionId:"fixture-session",prefix:"7",args:["fixture","song"],replyNYX:async text=>replies.push(text),message:{}};
 const flow=createFlow({now:()=>clock,ttlMs:100,logger:{warn:x=>logs.push(x)},searchTracks:async q=>{calls.push(["search",q]);return [track,second];},downloadTrack:async link=>{calls.push(["download",link]);return {buffer:bytes,title:track.title,format:"mp3",mimetype:"audio/mpeg"};},...overrides});
 const render=async(c,item,types,token,count)=>{menu={item,types,token,count};};
 const send=async(sock,chat,payload,quoted)=>{sent.push({sock,chat,payload,quoted});};
 return {ctx,flow,replies,calls,sent,logs,render,send,get menu(){return menu;},setClock:n=>clock=n,pick(type="document"){return {...ctx,args:[type,menu.token]};}};
}
test("active API flow selects first result and offers only audio and document",async()=>{
 const f=setup();await f.flow.search(f.ctx,f.render);
 assert.equal(f.menu.item.id,track.videoId);assert.equal(f.menu.item.title,track.title);
 assert.deepEqual(f.menu.types,["audio","document"]);assert.equal(f.menu.count,2);
 assert.deepEqual(f.calls,[["search","fixture song"]]);
});
test("active flow binds menu to chat, sender, socket and session, and consumes it only once",async()=>{
 const f=setup();await f.flow.search(f.ctx,f.render);const pick=f.pick();
 for(const ctx of [{...pick,chat:"other"},{...pick,sender:"other"},{...pick,sock:{}},{...pick,sessionId:"other"},{...pick,args:["video",f.menu.token]}])await f.flow.choose(ctx,f.send);
 assert.equal(f.sent.length,0);assert.equal(f.calls.length,1);
 await f.flow.choose(pick,f.send);await f.flow.choose(pick,f.send);
 assert.equal(f.sent.length,1);assert.deepEqual(f.sent[0].payload.document,bytes);
 assert.equal(f.sent[0].payload.mimetype,"audio/mpeg");
 assert.deepEqual(f.calls,[["search","fixture song"],["download",track.link]]);
});
test("active flow expires unused menu without fetching media",async()=>{
 const f=setup();await f.flow.search(f.ctx,f.render);f.setClock(101);await f.flow.choose(f.pick("audio"),f.send);
 assert.equal(f.calls.length,1);assert.equal(f.sent.length,0);
});
test("active flow consumes concurrent duplicate clicks before delivery",async()=>{
 let count=0,release;const pending=new Promise(r=>release=r);
 const f=setup({downloadTrack:async()=>{count++;await pending;return {buffer:bytes,format:"mp3",mimetype:"audio/mpeg"};}});
 await f.flow.search(f.ctx,f.render);const pick=f.pick("audio"),first=f.flow.choose(pick,f.send);
 await f.flow.choose(pick,f.send);release();await first;
 assert.equal(count,1);assert.equal(f.sent.length,1);assert.deepEqual(f.sent[0].payload.audio,bytes);assert.equal(f.sent[0].payload.ptt,false);
});
test("active flow handles no results and rejects invalid query without contacting provider",async()=>{
 let calls=0;const f=setup({searchTracks:async()=>{calls++;return [];}});
 await f.flow.search({...f.ctx,args:[]},()=>assert.fail("unexpected render"));
 assert.equal(calls,0);await f.flow.search(f.ctx,()=>assert.fail("unexpected render"));assert.equal(calls,1);
 assert.match(f.replies.at(-1),/Nenhum resultado/);
});
test("active flow invalidates failed render and reports sanitized errors",async()=>{
 const f=setup();let token;
 await f.flow.search(f.ctx,async(c,item,types,t)=>{token=t;throw Object.assign(Error("private fixture detail"),{code:"RENDER_FAILED"});});
 await f.flow.choose({...f.ctx,args:["document",token]},f.send);
 assert.equal(f.calls.length,1);assert.equal(f.sent.length,0);assert.equal(f.logs.length,1);
 assert.match(f.logs[0],/code=RENDER_FAILED/);assert.doesNotMatch(f.logs[0],/private fixture detail/);
});

test("play distinguishes API search and interactive menu failure without leaking upstream error",async()=>{
 const err=Object.assign(Error("private fixture"),{code:"FIXTURE_FAILURE",status:503});
 const f=setup({searchTracks:async()=>{throw err;}});
 await f.flow.search(f.ctx,()=>assert.fail("no render"));
 assert.match(f.logs[0],/stage=search code=FIXTURE_FAILURE status=503/);
 assert.match(f.replies.at(-1),/pesquisa na API/);
 const g=setup();
 await g.flow.search(g.ctx,async()=>{throw err;});
 assert.match(g.logs[0],/stage=menu code=FIXTURE_FAILURE status=503/);
 assert.match(g.replies.at(-1),/envio do menu/);
 assert.doesNotMatch([...f.logs,...g.logs,...f.replies,...g.replies].join("\n"),/private fixture/);
});
test("play distinguishes API download and uncertain WhatsApp delivery and never resends",async()=>{
 const err=Object.assign(Error("private fixture"),{code:"FIXTURE_FAILURE"});
 const f=setup({downloadTrack:async()=>{throw err;}});
 await f.flow.search(f.ctx,f.render);await f.flow.choose(f.pick(),f.send);
 assert.match(f.logs[0],/stage=download/);assert.match(f.replies.at(-1),/API não entregou/);assert.equal(f.sent.length,0);
 const g=setup();await g.flow.search(g.ctx,g.render);
 const pick=g.pick();let sends=0;const send=async()=>{sends++;throw err;};
 await g.flow.choose(pick,send);await g.flow.choose(pick,send);
 assert.equal(sends,1);assert.match(g.logs[0],/stage=delivery/);
 assert.ok(g.replies.some(x=>/não consegui confirmar o envio pelo WhatsApp/.test(x)));
 const h=setup({downloadTrack:async()=>({buffer:Buffer.alloc(0)})});
 await h.flow.search(h.ctx,h.render);await h.flow.choose(h.pick(),h.send);
 assert.match(h.logs[0],/stage=download code=PLAY_MP3_INVALID/);assert.equal(h.sent.length,0);
});
test("cover metadata never causes a second image submission after choosing a format",async()=>{
 for(const type of ["audio","document"]){
  const f=setup({
   searchTracks:async()=>[{...track,thumbnailUrl:"https://example.invalid/menu.jpg"}],
   downloadTrack:async()=>({buffer:bytes,thumbnailUrl:"https://example.invalid/fixture.jpg",format:"mp3",mimetype:"audio/mpeg"})
  });
  await f.flow.search(f.ctx,f.render);
  assert.equal(f.menu.item.thumbnailUrl,"https://example.invalid/menu.jpg");
  await f.flow.choose(f.pick(type),f.send);
  assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].payload.image,undefined);
  assert.deepEqual(f.sent[0].payload[type],bytes);
  assert.equal(f.logs.length,0);
 }
});

test("play explains BOT_CHECK and does not send or retry media",async()=>{
 let calls=0;
 const f=setup({downloadTrack:async()=>{calls++;throw Object.assign(Error("private fixture"),{code:"PLAY_LOCAL_DOWNLOAD_FAILED",providerCode:"BOT_CHECK",localPhase:"metadata"});}});
 await f.flow.search(f.ctx,f.render);const pick=f.pick();await f.flow.choose(pick,f.send);await f.flow.choose(pick,f.send);
 assert.equal(calls,1);assert.equal(f.sent.length,0);
 assert.match(f.logs[0],/provider=BOT_CHECK/);
 assert.ok(f.replies.some(x=>/YouTube recusou/.test(x)));
});
