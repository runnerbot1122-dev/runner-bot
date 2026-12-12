"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {proto}=require("@whiskeysockets/baileys");
const {flow}=require("../src/utils/runnerMediaFlow");
const {loadCover}=require("../src/utils/runnerMediaCover");
const play=require("../src/commands/member/play");

test("deployed Baileys serializes the real play command with original thumbnail and buttons",async t=>{
 const id="local-library:"+"a".repeat(64);
 const videoLink="https://www.youtube.com/watch?v=abcdefghijk";
 const image=await loadCover(id);
 assert.ok(image?.length);
 const calls=[];
 let uploads=0,relayed;
 t.mock.method(globalThis,"fetch",async url=>{
   calls.push(String(url));
   assert.equal(String(url),"https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg");
   return new Response(image,{headers:{"content-type":"image/jpeg"}});
 });
 t.mock.method(flow,"search",async(ctx,render)=>{
   await render(ctx,{id,title:"Synthetic title",artist:"Synthetic channel",duration_ms:316000,videoLink,formats:["mp3","mp4"]},["audio","document","video"],"a".repeat(32),1);
 });
 const sock={
   user:{id:"10000000000@s.whatsapp.net"},
   waUploadToServer:async()=>{uploads++;return {mediaUrl:"https://example.invalid/fixture",directPath:"/fixture"};},
   relayMessage:async(chat,message,options)=>{assert.equal(chat,"10000000001@s.whatsapp.net");assert.ok(options.messageId);relayed=message;}
 };
 await play.execute({chat:"10000000001@s.whatsapp.net",sender:"10000000002@s.whatsapp.net",sock});
 assert.equal(calls.length,1);assert.equal(uploads,1);assert.ok(relayed);
 const decoded=proto.Message.decode(proto.Message.encode(relayed).finish());
 const menu=decoded.viewOnceMessage.message.interactiveMessage;
 assert.equal(menu.header.hasMediaAttachment,true);
 assert.equal(menu.header.imageMessage.url,"https://example.invalid/fixture");
 assert.equal(menu.header.imageMessage.mimetype,"image/jpeg");
 assert.equal(menu.nativeFlowMessage.buttons.length,3);
 assert.deepEqual(menu.nativeFlowMessage.buttons.map(b=>JSON.parse(b.buttonParamsJson).id),["play_audio|"+"a".repeat(32),"play_document|"+"a".repeat(32),"play_video|"+"a".repeat(32)]);
 assert.match(menu.body.text,/5:16/);
});
test("real play command still serializes selectable buttons when thumbnail is missing",async t=>{
 let relayed,uploads=0;
 t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:404}));
 t.mock.method(flow,"search",async(ctx,render)=>{
   await render(ctx,{id:"local-library:"+"a".repeat(64),title:"Fixture",artist:"Fixture",duration_ms:1000,videoLink:"https://www.youtube.com/watch?v=abcdefghijk",formats:["mp3"]},["audio","document"],"b".repeat(32),1);
 });
 await play.execute({chat:"10000000001@s.whatsapp.net",sock:{user:{id:"10000000000@s.whatsapp.net"},waUploadToServer:async()=>{uploads++;throw Error("unexpected upload");},relayMessage:async(_,message)=>{relayed=message;}}});
 assert.equal(uploads,0);
 const menu=proto.Message.decode(proto.Message.encode(relayed).finish()).viewOnceMessage.message.interactiveMessage;
 assert.ok(!menu.header?.imageMessage);
 assert.equal(menu.nativeFlowMessage.buttons.length,2);
});
