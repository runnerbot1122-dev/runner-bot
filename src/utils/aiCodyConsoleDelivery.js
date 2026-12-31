"use strict";
const https=require("node:https"),dns=require("node:dns/promises");
const {normalizeRemoteImageUrl,publicIPv4,fetchRemotePollAsset}=require("./gitplogPollRemoteAssets");
const {sendNativeSoundSticker}=require("../../packages/runner-baileys/gitplog-sound-sticker");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const MAX=1024*1024;
const fail=()=>Error("cody_media_unavailable");
function abortable(p,signal){
 if(signal.aborted)return Promise.reject(fail());
 return new Promise((resolve,reject)=>{
  const abort=()=>reject(fail());
  signal.addEventListener("abort",abort,{once:true});
  Promise.resolve(p).then(resolve,reject).finally(()=>signal.removeEventListener("abort",abort));
 });
}
async function fetchMedia(raw,{lookup=dns.lookup,request=https.request}={}){
 const u=normalizeRemoteImageUrl(raw),signal=AbortSignal.timeout(8000);
 const ips=await abortable(lookup(u.hostname,{family:4,all:true,verbatim:true}),signal);
 if(!Array.isArray(ips)||!ips.length||ips.some(x=>x.family!==4||!publicIPv4(x.address)))throw fail();
 return abortable(new Promise((resolve,reject)=>{
  const req=request(u,{method:"GET",agent:false,family:4,autoSelectFamily:false,servername:u.hostname,rejectUnauthorized:true,signal,
   lookup(host,opts,cb){if(host!==u.hostname)return cb(fail());if(opts?.all)return cb(null,[ips[0]]);cb(null,ips[0].address,4);},
   headers:{"accept-encoding":"identity"}},res=>{
   res.on("error",reject);
   const length=res.headers["content-length"];
   if(res.statusCode!==200||res.headers["content-encoding"]&&res.headers["content-encoding"]!=="identity"||length!==undefined&&(!/^\d+$/.test(String(length))||Number(length)>MAX)){res.destroy();reject(fail());return;}
   let total=0;const chunks=[];
   res.on("data",chunk=>{total+=chunk.length;if(total>MAX){res.destroy();reject(fail());}else chunks.push(chunk);});
   res.on("aborted",()=>reject(fail()));
   res.on("end",()=>{if(total<12||length!==undefined&&Number(length)!==total)return reject(fail());resolve(Buffer.concat(chunks,total));});
  });
  req.on("error",reject);req.end();
 }),signal);
}
async function prepare(ctx,request,{getImage=fetchRemotePollAsset,getMedia=fetchMedia,encodeClip,sendSticker=sendNativeSoundSticker,resize}={}){
 if(!allowedOwnerChat(ctx))throw fail();
 const a=request.arguments;
 if(request.operation==="cody_card"){
  if(typeof ctx.sock?.sendLocationButtonCard!=="function")throw fail();
  const bytes=await getImage(a.thumbnailUrl);
  const thumbnail=await (resize?resize(bytes):require("sharp")(bytes,{limitInputPixels:16000000}).resize(192,192,{fit:"inside",withoutEnlargement:true}).jpeg({quality:76}).toBuffer());
  if(!Buffer.isBuffer(thumbnail)||thumbnail.length>65536||thumbnail[0]!==255||thumbnail[1]!==216||thumbnail.at(-2)!==255||thumbnail.at(-1)!==217)throw fail();
  return ()=>ctx.sock.sendLocationButtonCard(ctx.chat,{title:a.title,subtitle:a.subtitle,text:a.text,thumbnail,buttons:a.buttons,latitude:0,longitude:0});
 }
 if(request.operation==="cody_sticker"){
  const [webp,audio]=await Promise.all([getMedia(a.stickerUrl),getMedia(a.audioUrl)]);
  if(webp.toString("ascii",0,4)!=="RIFF"||webp.toString("ascii",8,12)!=="WEBP")throw fail();
  const ext=audio.toString("ascii",0,4)==="OggS"?"ogg":audio.toString("ascii",0,3)==="ID3"||audio[0]===255&&(audio[1]&224)===224?"mp3":null;
  if(!ext)throw fail();
  const make=encodeClip||((...args)=>import("../../figurinha-com-som/lib/soundSticker.mjs").then(kit=>kit.prepareClip(...args)));
  const clip=await make(audio,ext,{start:0,seconds:30});
  return ()=>sendSticker(ctx.sock,ctx.chat,{webp,clip,quoted:ctx.message});
 }
 throw fail();
}
module.exports={prepare,fetchMedia};