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

test("sound sticker reader prefers the audio-bearing native envelope and retains the original object",async()=>{
 const kit=await import("../figurinha-com-som/lib/soundSticker.mjs");
 const plain={mimetype:"image/webp"},withAudio={mimetype:"image/webp",audioMessage:{seconds:1,waveform:Buffer.alloc(64)}};
 const wrapped={audioStickerMessage:{message:{stickerMessage:withAudio}}};
 assert.equal(kit.stickerOf({stickerMessage:withAudio}),withAudio);
 assert.equal(kit.stickerOf(wrapped),withAudio);
 assert.equal(kit.stickerOf({...wrapped,stickerMessage:plain}),withAudio);
 assert.equal(kit.stickerOf({stickerMessage:plain}),plain);
 assert.equal(kit.stickerOf({}),null);
 const clip=await kit.getStickerSound(withAudio,{download:async(node,type)=>{assert.equal(node,withAudio.audioMessage);assert.equal(type,"audio");return ogg;}});
 assert.equal(clip.seconds,1);assert.deepEqual(clip.ogg,ogg);
 assert.equal(await kit.getStickerSound(plain,{download:()=>assert.fail("plain sticker has no audio")}),null);
});
test("failed or invalid audio restoration cannot silently produce a plain sticker",async()=>{
 const kit=await import("../figurinha-com-som/lib/soundSticker.mjs");
 const sticker={audioMessage:{seconds:1}};
 for(const download of [async()=>{throw Error("fixture");},async()=>Buffer.alloc(0),async()=>Buffer.from("not opus")]){
  await assert.rejects(kit.getStickerSound(sticker,{download}),error=>error instanceof kit.SoundStickerError&&error.code==="STICKER_AUDIO_UNAVAILABLE");
 }
});

test("sound sticker animation flag follows genuine RIFF animation chunks and reports only audio metadata presence",async()=>{
 const {animatedWebp,summarizeSubmittedSound}=require("../packages/runner-baileys/gitplog-sound-sticker");
 const chunk=Buffer.concat([Buffer.from("ANIM"),Buffer.from([6,0,0,0]),Buffer.alloc(6)]);
 const animated=Buffer.concat([Buffer.from("RIFF"),Buffer.alloc(4),Buffer.from("WEBP"),chunk]);
 animated.writeUInt32LE(animated.length-8,4);
 assert.equal(animatedWebp(animated),true);
 assert.equal(animatedWebp(webp),false);
 assert.equal(animatedWebp(Buffer.from("RIFF0000WEBPfakeANIM")),false);
 const audioMessage={seconds:1,mediaKey:Buffer.from("private-fixture"),directPath:"/private-fixture"};
 const msg={message:{stickerMessage:{isAnimated:true,audioMessage}}};
 const result=summarizeSubmittedSound(msg);
 assert.deepEqual(result,{shape:"direct",audioPresent:true,audioMediaKeyPresent:true,audioLocationPresent:true,audioSeconds:1,animated:true});
 assert.doesNotMatch(JSON.stringify(result),/private-fixture/);
 assert.equal(summarizeSubmittedSound({}).shape,"unobserved");
 let calls=0;
 await sendNativeSoundSticker({async sendMessage(jid,content){calls++;assert.equal(content.isAnimated,true);return msg;}},"123@g.us",{...fixture(),webp:animated});
 assert.equal(calls,1);
});
