"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {makeContent,sendNativeSoundSticker,verifyNativeCodec}=require("../packages/runner-baileys/gitplog-sound-sticker");
const webp=Buffer.from("RIFF0000WEBPfixture"),ogg=Buffer.concat([Buffer.from("OggS"),Buffer.alloc(24),Buffer.from("OpusHead")]);
const fixture=()=>({webp,clip:{ogg,seconds:1,waveform:Buffer.alloc(64)}});
test("native sound sticker uses one message with local WebP and Opus media",async()=>{
 const calls=[],quoted={key:{id:"fixture"}};
 const sock={sendMessage:async(...args)=>{calls.push(args);return {key:{id:"reply"}};}};
 await sendNativeSoundSticker(sock,"123@g.us",{...fixture(),quoted,mentions:["123@s.whatsapp.net"]});
 assert.equal(calls.length,1);assert.deepEqual(calls[0][1].sticker,webp);
 assert.deepEqual(calls[0][1].stickerAudio.audio,ogg);
 assert.equal(calls[0][1].stickerAudio.mimetype,"audio/ogg; codecs=opus");
 assert.equal(calls[0][2].quoted,quoted);
});
test("native sound sticker rejects invalid bytes, duration and uncertain sends without retry",async()=>{
 assert.throws(()=>makeContent({...fixture(),webp:Buffer.from("bad")}),/MEDIA_INVALID/);
 assert.throws(()=>makeContent({...fixture(),clip:{ogg,seconds:31}}),/MEDIA_INVALID/);
 let calls=0;
 await assert.rejects(sendNativeSoundSticker({sendMessage:async()=>{calls++;throw Error("uncertain");}},"123@g.us",fixture()),/uncertain/);
 assert.equal(calls,1);
 assert.equal(verifyNativeCodec({}),false);
});
