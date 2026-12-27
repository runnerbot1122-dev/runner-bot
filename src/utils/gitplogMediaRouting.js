"use strict";
// The caller retains ownership, ordinary-media selection, MIME, size and
// streaming checks. This adapter only dispatches a reviewed CDN request.
const {providerFor}=require("./gitplogPollRouting");
function createMediaRouter({getRegistry=()=>require("./gitplogPublicPoll").registry,env=process.env,official=()=>require("@whiskeysockets/baileys")}={}){
 return async function readMedia(ctx,input,type,options){
  const registry=getRegistry();
  const provider=providerFor(ctx,{registry,env});
  if(provider==="unbound")throw Error("gitplog_media_unavailable");
  // Do not widen the existing approved WhatsApp CDN contract.
  let url;
  try{url=new URL(input?.url);}catch{throw Error("media_location_invalid");}
  if(url.origin!=="https://mmg.whatsapp.net"||url.username||url.password||url.hash||url.pathname==="/"||!["image","audio","document","video"].includes(type)||options?.options?.maxRedirects!==0)throw Error("media_location_invalid");
  const media={mediaKey:input.mediaKey,url:url.href};
  if(provider==="gitplog")return registry.readMediaFor(ctx,media,type,options);
  const sdk=official();
  return sdk.downloadContentFromMessage(media,type,options);
 };
}
const readMedia=createMediaRouter();
module.exports={createMediaRouter,readMedia};
