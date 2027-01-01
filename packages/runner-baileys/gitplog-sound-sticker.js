"use strict";
// Native Gitplog stickerAudio content. Media is already prepared by the
// existing local encoder; no external URL, separate audio message or patch.
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const MAX_WEBP=1024*1024,MAX_OGG=1024*1024;
function verifyNativeCodec(sdk){
 const M=sdk?.proto?.Message;
 if(!M?.encode||!M?.decode||!M?.fromObject)return false;
 try{
  const v={audioStickerMessage:{message:{stickerMessage:{mimetype:"image/webp",audioMessage:{seconds:2,mimetype:"audio/ogg; codecs=opus"}}}}};
  const out=M.decode(M.encode(M.fromObject(v)).finish()).audioStickerMessage?.message?.stickerMessage;
  return out?.mimetype==="image/webp"&&out.audioMessage?.seconds===2&&out.audioMessage.mimetype==="audio/ogg; codecs=opus";
 }catch{return false;}
}
function validateMedia({webp,clip}={}){
 if(!Buffer.isBuffer(webp)||webp.length<12||webp.length>MAX_WEBP||webp.toString("ascii",0,4)!=="RIFF"||webp.toString("ascii",8,12)!=="WEBP"||
 !Buffer.isBuffer(clip?.ogg)||clip.ogg.length<28||clip.ogg.length>MAX_OGG||clip.ogg.toString("ascii",0,4)!=="OggS"||!clip.ogg.includes(Buffer.from("OpusHead"))||
 !Number.isInteger(clip.seconds)||clip.seconds<1||clip.seconds>30)throw Error("GITPLOG_STICKER_MEDIA_INVALID");
}
function animatedWebp(bytes){
 // Inspect actual RIFF chunk boundaries instead of matching arbitrary metadata.
 for(let offset=12;offset+8<=bytes.length;){
  const kind=bytes.toString("ascii",offset,offset+4),length=bytes.readUInt32LE(offset+4);
  const next=offset+8+length+(length&1);
  if(next>bytes.length)break;
  if(kind==="ANIM"&&length>=6)return true;
  offset=next;
 }
 return false;
}
function summarizeSubmittedSound(result){
 const direct=result?.message?.stickerMessage,wrapped=result?.message?.audioStickerMessage?.message?.stickerMessage;
 const sticker=direct?.audioMessage?direct:wrapped?.audioMessage?wrapped:direct||wrapped;
 const audio=sticker?.audioMessage;
 return {shape:sticker===direct&&direct?"direct":sticker===wrapped&&wrapped?"wrapped":"unobserved",
  audioPresent:Boolean(audio),audioMediaKeyPresent:Boolean(audio?.mediaKey?.length),
  audioLocationPresent:Boolean(audio?.directPath||audio?.url),
  audioSeconds:Number.isFinite(Number(audio?.seconds))?Number(audio.seconds):null,
  animated:sticker?Boolean(sticker.isAnimated):null};
}
async function withContent(options,consume){
 validateMedia(options);
 const {webp,clip,mentions,contextInfo}=options;
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"gitplog-sticker-"));
 try{
 const stickerPath=path.join(dir,"sticker.webp"),audioPath=path.join(dir,"sound.ogg");
 await fs.writeFile(stickerPath,webp,{mode:0o600,flag:"wx"});
 await fs.writeFile(audioPath,clip.ogg,{mode:0o600,flag:"wx"});
 const waveform=Buffer.isBuffer(clip.waveform)&&clip.waveform.length===64?Buffer.from(clip.waveform):Buffer.alloc(64);
 return await consume({sticker:{url:stickerPath},isAnimated:animatedWebp(webp),stickerAudio:{url:audioPath,mimetype:"audio/ogg; codecs=opus",seconds:clip.seconds,ptt:true,waveform},
 ...(Array.isArray(mentions)&&mentions.length?{mentions}:{}),...(contextInfo?{contextInfo}:{})});
 }finally{await fs.rm(dir,{recursive:true,force:true}).catch(()=>{});}
}
async function sendNativeSoundSticker(sock, jid, options) {
  if (typeof sock?.sendMessage !== "function" || typeof jid !== "string" || !/^[0-9]+(?:-[0-9]+)?@(s\.whatsapp\.net|lid|g\.us)$/.test(jid)) {
    throw Error("gitplog_sticker_context_invalid");
  }
  validateMedia(options);
  const { webp, clip, mentions, contextInfo, quoted } = options;
  let g = null;
  if (process.env.CI !== "true" && typeof sock.waUploadToServer === "function" && typeof sock.relayMessage === "function") {
    try { g = require("gitplog"); } catch {}
  }
  if (g?.prepareWAMessageMedia && g?.generateWAMessageFromContent) {
    try {
      const upload = sock.waUploadToServer;
      const st = await g.prepareWAMessageMedia({ sticker: webp }, { upload });
      const au = await g.prepareWAMessageMedia({ audio: clip.ogg, ptt: false }, { upload });
      const sm = st?.stickerMessage, am = au?.audioMessage;
      if (!sm || !am) throw Error("gitplog_sticker_media_invalid");
      sm.isAnimated = animatedWebp(webp);
      sm.width = 512;
      sm.height = 512;
      am.ptt = false;
      am.seconds = clip.seconds;
      am.waveform = Buffer.isBuffer(clip.waveform) && clip.waveform.length === 64 ? Buffer.from(clip.waveform) : Buffer.alloc(64, 0x40);
      if (Array.isArray(mentions) && mentions.length) sm.contextInfo = { ...(sm.contextInfo || {}), mentionedJid: mentions };
      if (contextInfo) sm.contextInfo = { ...(sm.contextInfo || {}), ...contextInfo };
      sm.audioMessage = am;
      const full = g.generateWAMessageFromContent(jid, { stickerMessage: sm }, quoted ? { quoted } : {});
      await sock.relayMessage(jid, full.message, { messageId: full.key.id });
      console.log("[FIG-SOM] stage=submitted " + JSON.stringify({ shape: "direct", audioPresent: true, audioMediaKeyPresent: Boolean(am.mediaKey?.length), audioLocationPresent: Boolean(am.directPath || am.url), audioSeconds: am.seconds, animated: sm.isAnimated, ptt: am.ptt, waveform: am.waveform.length }));
      return full;
    } catch (err) {
      if (err.message === "gitplog_sticker_media_invalid") throw err;
      throw Object.assign(Error("não foi possível confirmar o envio da figurinha com som.", { cause: err }), { code: "gitplog_sticker_submission_uncertain" });
    }
  }
  return withContent(options, async content => {
    try {
      const result = await sock.sendMessage(jid, content, quoted ? { quoted } : {});
      console.log("[FIG-SOM] stage=submitted " + JSON.stringify(summarizeSubmittedSound(result)));
      return result;
    } catch (err) {
      throw Object.assign(Error("não foi possível confirmar o envio da figurinha com som.", { cause: err }), { code: "gitplog_sticker_submission_uncertain" });
    }
  });
}

module.exports={verifyNativeCodec,validateMedia,withContent,sendNativeSoundSticker,animatedWebp,summarizeSubmittedSound};
