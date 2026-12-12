"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {flow}=require("../src/utils/runnerMediaFlow");
const {loadCover}=require("../src/utils/runnerMediaCover");
const play=require("../src/commands/member/play");
const id="local-library:"+"a".repeat(64);
const videoLink="https://www.youtube.com/watch?v=abcdefghijk";
const track={id,title:"Synthetic title",artist:"Synthetic channel",duration_ms:316000,videoLink,formats:["mp3"]};
const token="a".repeat(32);
const bytes=Buffer.from("synthetic fixture");

for(const withCover of [true,false])test("play sends MP3 automatically "+(withCover?"with original thumbnail":"without thumbnail"),async t=>{
 const image=await loadCover(id);
 assert.ok(image?.length);
 const calls=[],sent=[],replies=[];
 t.mock.method(globalThis,"fetch",async url=>{
   calls.push(String(url));assert.equal(String(url),"https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg");
   return withCover?new Response(image,{headers:{"content-type":"image/jpeg"}}):new Response(null,{status:404});
 });
 t.mock.method(flow,"search",async(ctx,render)=>render(ctx,track,["audio","document"],token,1));
 t.mock.method(flow,"choose",async(ctx,send)=>{
   assert.deepEqual(ctx.args,["audio",token]);
   await send(ctx.sock,ctx.chat,{audio:bytes,mimetype:"audio/mpeg",ptt:false,fileName:"Synthetic title.mp3"});
 });
 await play.execute({chat:"10000000001@s.whatsapp.net",sender:"10000000002@s.whatsapp.net",replyNYX:async text=>replies.push(text),sock:{sendMessage:async(chat,payload)=>{assert.equal(chat,"10000000001@s.whatsapp.net");sent.push(payload);}}});
 assert.equal(calls.length,1);
 assert.equal(sent.length,withCover?2:1);
 if(withCover)assert.deepEqual(sent[0].image,image);
 else assert.match(replies[0],/Synthetic title/);
 assert.deepEqual(sent.at(-1).audio,bytes);
 assert.equal(sent.at(-1).mimetype,"audio/mpeg");
 assert.equal(sent.at(-1).ptt,false);
});
test("play keeps metadata-only response when audio is unavailable",async t=>{
 const replies=[];
 t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:404}));
 t.mock.method(flow,"search",async(ctx,render,preview)=>{
   assert.equal(await preview(ctx,{link:videoLink},"Fixture"),false);
   await ctx.replyNYX(videoLink);
 });
 t.mock.method(flow,"choose",()=>assert.fail("no audio job for unavailable track"));
 await play.execute({chat:"chat",sock:{},replyNYX:async text=>replies.push(text)});
 assert.deepEqual(replies,[videoLink]);
});
