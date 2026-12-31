"use strict";
// Connect the SDK contract to the existing dynamic catalog flow. No SDK is
// installed or loaded automatically; the caller must supply an audited runtime,
// a rights-aware catalog, and a vetted media reader. Never fetch arbitrary URLs
// from a chat or from a provider response directly in the WhatsApp process.
const {createCatalogMedia,normalizeBtchMetadata}=require("./runnerBtchMediaContract");
const fail=code=>Object.assign(Error(code),{code});
const VIDEO_ID=/^[A-Za-z0-9_-]{11}$/;
function approvedSource(asset,id){
 if(asset?.id!==id||asset.downloadAndRedistribute!==true||
   !Number.isInteger(asset.duration_ms)||asset.duration_ms<1||asset.duration_ms>600000)throw fail("PLAY_INVALID_VIDEO");
 let u;
 try{u=new URL(asset.sourceUrl);}catch{throw fail("PLAY_INVALID_VIDEO");}
 const video=u.searchParams.get("v");
 if(u.origin!=="https://www.youtube.com"||u.username||u.password||u.pathname!=="/watch"||!VIDEO_ID.test(video||""))throw fail("PLAY_INVALID_VIDEO");
 return "https://www.youtube.com/watch?v="+video;
}
function createBtchMedia({sdk,searchCatalog,lookupAsset,readVerifiedAudio}={}){
 if(typeof sdk?.youtube!=="function"||[searchCatalog,lookupAsset,readVerifiedAudio].some(fn=>typeof fn!=="function"))throw fail("PLAY_API_CONFIG_INVALID");
 return createCatalogMedia({
  searchCatalog,lookupAsset,
  readApprovedAudio:async id=>{
   const asset=await lookupAsset(id),sourceUrl=approvedSource(asset,id);
   let result;
   try{result=await sdk.youtube(sourceUrl);}catch{throw fail("PLAY_PROVIDER_REFUSED");}
   normalizeBtchMetadata(result);
   let media;
   try{media=new URL(result.mp3);}catch{throw fail("PLAY_NO_AUDIO");}
   if(media.protocol!=="https:"||media.username||media.password||media.port||media.hash)throw fail("PLAY_NO_AUDIO");
   // The independently trusted reader must validate provider host, DNS/IP,
   // redirects, authorization, size and codec before returning converted Opus.
   // Check permission again after the SDK call; never retry denied requests.
   const latest=await lookupAsset(id);
   if(approvedSource(latest,id)!==sourceUrl||latest.duration_ms!==asset.duration_ms)throw fail("PLAY_INVALID_VIDEO");
   return readVerifiedAudio({id,sourceUrl,mediaUrl:media.href,durationMs:asset.duration_ms});
  }
 });
}
module.exports={createBtchMedia};
