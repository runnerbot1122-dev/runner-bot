"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validateMedia,sendNativeSoundSticker,verifyNativeCodec}=require("../packages/runner-baileys/gitplog-sound-sticker");
const webp=Buffer.from("RIFF0000WEBPfixture"),ogg=Buffer.concat([Buffer.from("OggS"),Buffer.alloc(24),Buffer.from("OpusHead")]);
const fixture=()=>({webp,clip:{ogg,seconds:1,waveform:Buffer.alloc(64)}});
test("native sound sticker uses one message with local WebP and Opus media",async()=>{
 const fs=require("node:fs/promises");const calls=[],quoted={key:{id:"fixture"}};
 const sock={sendMessage:async(...args)=>{calls.push(args);assert.deepEqual(await fs.readFile(args[1].sticker.url),webp);assert.deepEqual(await fs.readFile(args[1].stickerAudio.url),ogg);return {key:{id:"reply"}};}};
 await sendNativeSoundSticker(sock,"123@g.us",{...fixture(),quoted,mentions:["123@s.whatsapp.net"]});
 assert.equal(calls.length,1);await assert.rejects(fs.stat(calls[0][1].sticker.url),{code:"ENOENT"});
 await assert.rejects(fs.stat(calls[0][1].stickerAudio.url),{code:"ENOENT"});
 assert.equal(calls[0][1].stickerAudio.mimetype,"audio/ogg; codecs=opus");
 assert.equal(calls[0][2].quoted,quoted);
});
test("native sound sticker rejects invalid bytes, duration and uncertain sends without retry",async()=>{
 assert.throws(()=>validateMedia({...fixture(),webp:Buffer.from("bad")}),/MEDIA_INVALID/);
 assert.throws(()=>validateMedia({...fixture(),clip:{ogg,seconds:31}}),/MEDIA_INVALID/);
 let calls=0,audioPath;
 await assert.rejects(sendNativeSoundSticker({sendMessage:async(_jid,content)=>{calls++;audioPath=content.stickerAudio.url;throw Error("uncertain");}},"123@g.us",fixture()),{code:"GITPLOG_STICKER_SUBMISSION_UNCERTAIN"});
 assert.equal(calls,1);await assert.rejects(require("node:fs/promises").stat(audioPath),{code:"ENOENT"});
 assert.equal(verifyNativeCodec({}),false);
});
