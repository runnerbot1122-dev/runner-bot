"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const MAX_COVER_BYTES=512*1024;
const ASSETS=path.resolve(__dirname,"../../assets");
const TRACK=/^local-library:([a-f0-9]{64})$/;

async function readCover(file){
 let handle;
 try{
   handle=await fs.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   const stat=await handle.stat();
   if(!stat.isFile()||stat.size<4||stat.size>MAX_COVER_BYTES)return null;
   const bytes=Buffer.alloc(stat.size);
   let offset=0;
   while(offset<bytes.length){
     const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);
     if(!bytesRead)return null;
     offset+=bytesRead;
   }
   const after=await handle.stat();
   if(after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==stat.ctimeMs)return null;
   if(bytes[0]!==0xff||bytes[1]!==0xd8||bytes[2]!==0xff||bytes.at(-2)!==0xff||bytes.at(-1)!==0xd9)return null;
   return bytes;
 }catch{return null;}
 finally{await handle?.close().catch(()=>{});}
}
async function loadCover(trackId,{assetsDir=ASSETS}={}){
 const match=typeof trackId==="string"&&TRACK.exec(trackId);
 if(!match)return null;
 const customDir=path.resolve(assetsDir,"runner-media-covers");
 // Only operator-provisioned, local JPEGs. Never fetch a remote cover URL.
 try{
   if(await fs.realpath(customDir)===customDir){
     const custom=await readCover(path.join(customDir,match[1]+".jpg"));
     if(custom)return custom;
   }
 }catch{}
 return readCover(path.join(assetsDir,"menus","downloads.jpg"));
}
async function prepareCoverHeader({trackId,upload,prepareMedia,createHeader,load=loadCover}){
 try{
   const image=await load(trackId);
   if(!image||typeof upload!=="function")return undefined;
   const media=await prepareMedia({image},{upload});
   if(!media?.imageMessage)return undefined;
   return createHeader({title:" ",hasMediaAttachment:true,imageMessage:media.imageMessage});
 }catch{
   // An unavailable thumbnail must never prevent searching or selecting media.
   return undefined;
 }
}
module.exports={loadCover,prepareCoverHeader,MAX_COVER_BYTES};
