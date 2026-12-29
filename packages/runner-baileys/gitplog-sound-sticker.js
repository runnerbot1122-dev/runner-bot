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
async function sendNativeSoundSticker(sock,jid,options){
 if(typeof sock?.sendMessage!=="function"||typeof jid!=="string"||!/^[0-9]+(?:-[0-9]+)?@(s\.whatsapp\.net|lid|g\.us)$/.test(jid))throw Error("GITPLOG_STICKER_CONTEXT_INVALID");
 return withContent(options,async content=>{
  try{
   const result=await sock.sendMessage(jid,content,options.quoted?{quoted:options.quoted}:{});
   // This is evidence from SDK submission, not proof of client playback.
   console.log("[FIG-SOM] stage=submitted "+JSON.stringify(summarizeSubmittedSound(result)));
   return result;
  }
  catch(error){throw Object.assign(Error("Não foi possível confirmar o envio da figurinha com som.",{cause:error}),{code:"GITPLOG_STICKER_SUBMISSION_UNCERTAIN"});}
 });
}
module.exports={verifyNativeCodec,validateMedia,withContent,sendNativeSoundSticker,animatedWebp,summarizeSubmittedSound};
