"use strict";
// Only an exact, explicit call to the configured bot name can turn a
// name-only caption or own-media reply into an ordinary analysis request.
// Called after the existing chatbot mode/rate/owner routing.
const {normalizeJid}=require("./aiChatbot");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
function ordinary(m){
 return m&&typeof m==="object"&&!m.ephemeralMessage&&!m.viewOnceMessage&&!m.viewOnceMessageV2&&!m.viewOnceMessageV2Extension;
}
function normalize(s){
 return typeof s==="string"?s.normalize("NFKC").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/[!?.,]+$/u,"").trim():"";
}
function isNameOnly(text,name){
 const n=normalize(name),s=normalize(text);
 return n.length>=2&&n.length<=40&&Boolean(s)&&[n,"ei "+n,"oi "+n,"hey "+n].includes(s);
}
function addressedMediaContext(ctx,name){
 if(ctx?.naturalOwnerVerified!==true||ctx.isCommand||ctx.isInternal||ctx.aiToolCall===true||!allowedOwnerChat(ctx))return ctx;
 if(!isNameOnly(ctx.text,name))return ctx;
 const m=ctx.message?.message;
 if(!ordinary(m))return ctx;
 const info=m.extendedTextMessage?.contextInfo;
 const quoted=info?.quotedMessage;
 // Direct image/video captions are handled by the current handler.
 // Direct PDF captions follow their separate explicit-caption pipeline.
 // Text replies may target any of the four supported ordinary own media types.
 const candidates=[
  ["image",m.imageMessage||quoted?.imageMessage,"Analise esta imagem."],
  ["video",m.videoMessage||quoted?.videoMessage,"Analise este vídeo."],
  ["audio",quoted?.audioMessage,"Explique este áudio."],
  ["document",quoted?.documentMessage||quoted?.documentWithCaptionMessage?.message?.documentMessage,"Resuma este PDF."]
 ].filter(([,node])=>node);
 if(candidates.length!==1)return ctx;
 const [kind,node,prompt]=candidates[0];
 if(node.viewOnce===true||node.contextInfo?.expiration||node.contextInfo?.ephemeralSettingTimestamp)return ctx;
 if(info&&(info.expiration||info.ephemeralSettingTimestamp||!ordinary(quoted)||quoted.documentWithCaptionMessage?.message&&!ordinary(quoted.documentWithCaptionMessage.message)))return ctx;
 const direct=kind==="image"&&m.imageMessage===node||kind==="video"&&m.videoMessage===node;
 if(direct){
  if(typeof node.caption!=="string"||node.caption.trim()!==String(ctx.text).trim())return ctx;
 }else if(!info?.stanzaId||normalizeJid(info.participant)!==normalizeJid(ctx.sender)||info.remoteJid&&info.remoteJid!==ctx.chat)return ctx;
 const candidate={...ctx,text:prompt};
 const selectors={image:()=>require("./aiVision").selectImage(candidate),video:()=>require("./aiVideo").selectVideo(candidate),audio:()=>require("./aiAudio").selectAudio(candidate),document:()=>require("./aiDocument").selectDocument(candidate)};
 return selectors[kind]()===node?candidate:ctx;
}
module.exports={addressedMediaContext,isNameOnly};
