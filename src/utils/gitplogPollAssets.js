"use strict";
// Fixed local catalog only; never interpret a user identifier as a path.
const fs=require("node:fs/promises");
const {constants}=require("node:fs");
const path=require("node:path");
const {MAX_IMAGE_BYTES}=require("./gitplogPollImages");
const ROOT=path.resolve(__dirname,"../../assets/menus");
const ASSETS=Object.freeze({"menu-principal":"principal.jpg","menu-rank":"rank.jpg","menu-ia":"ia.jpg","menu-efeitos":"efeitos.jpg"});
async function resolvePollAsset(id){
 if(typeof id!=="string"||!Object.hasOwn(ASSETS,id))throw Error("poll_asset_unavailable");
 const file=path.join(ROOT,ASSETS[id]);
 if(await fs.realpath(file)!==file)throw Error("poll_asset_unavailable");
 const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const stat=await handle.stat();
  if(!stat.isFile()||stat.size<16||stat.size>MAX_IMAGE_BYTES)throw Error("poll_asset_unavailable");
  const buffer=Buffer.alloc(stat.size);
  let offset=0;
  while(offset<buffer.length){
   const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,offset);
   if(!bytesRead)throw Error("poll_asset_unavailable");
   offset+=bytesRead;
  }
  if((await handle.read(Buffer.alloc(1),0,1,offset)).bytesRead)throw Error("poll_asset_unavailable");
  return buffer;
 }finally{await handle.close();}
}
function listPollAssets(){return Object.keys(ASSETS);}
module.exports={resolvePollAsset,listPollAssets};
