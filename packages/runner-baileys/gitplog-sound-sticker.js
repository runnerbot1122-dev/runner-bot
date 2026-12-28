"use strict";
// Native Gitplog stickerAudio content. Media is already prepared by the
// existing local encoder; no external URL, separate audio message or patch.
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
function makeContent({webp,clip,mentions,contextInfo}={}){
 if(!Buffer.isBuffer(webp)||webp.length<12||webp.length>MAX_WEBP||webp.toString("ascii",0,4)!=="RIFF"||webp.toString("ascii",8,12)!=="WEBP"||
 !Buffer.isBuffer(clip?.ogg)||clip.ogg.length<28||clip.ogg.length>MAX_OGG||clip.ogg.toString("ascii",0,4)!=="OggS"||!clip.ogg.includes(Buffer.from("OpusHead"))||
 !Number.isInteger(clip.seconds)||clip.seconds<1||clip.seconds>30)throw Error("GITPLOG_STICKER_MEDIA_INVALID");
 const waveform=Buffer.isBuffer(clip.waveform)&&clip.waveform.length===64?Buffer.from(clip.waveform):Buffer.alloc(64);
 return {sticker:Buffer.from(webp),stickerAudio:{audio:Buffer.from(clip.ogg),mimetype:"audio/ogg; codecs=opus",seconds:clip.seconds,ptt:true,waveform},
 ...(Array.isArray(mentions)&&mentions.length?{mentions}:{}),...(contextInfo?{contextInfo}:{})};
}
async function sendNativeSoundSticker(sock,jid,options){
 if(typeof sock?.sendMessage!=="function"||typeof jid!=="string"||!/^[0-9]+(?:-[0-9]+)?@(s\.whatsapp\.net|lid|g\.us)$/.test(jid))throw Error("GITPLOG_STICKER_CONTEXT_INVALID");
 const content=makeContent(options);
 // No retry or silent conversion to a plain sticker after an uncertain send.
 return sock.sendMessage(jid,content,options.quoted?{quoted:options.quoted}:{});
}
module.exports={verifyNativeCodec,makeContent,sendNativeSoundSticker};
