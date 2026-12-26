"use strict";
const MAX_UPLOAD_SIZE=50*1024*1024;
const TYPES={imageMessage:"image",videoMessage:"video",audioMessage:"audio",documentMessage:"document",stickerMessage:"sticker"};
function unwrapPublicMedia(message){
 let current=message;
 for(let i=0;i<6;i++){
  if(!current||typeof current!=="object")return null;
  if(current.viewOnceMessage||current.viewOnceMessageV2||current.viewOnceMessageV2Extension||current.ephemeralMessage)throw Error("private_media");
  const nested=current.documentWithCaptionMessage?.message||current.editedMessage?.message;
  if(!nested)return current;
  current=nested;
 }
 throw Error("invalid_media");
}
function selectPublicMedia(message){
 const current=unwrapPublicMedia(message?.message);
 if(!current)return null;
 const pick=(m,quoted,author)=>{
  for(const type of Object.keys(TYPES)){
   const content=m?.[type]||(type==="stickerMessage"?m?.audioStickerMessage?.message?.stickerMessage:null);
   if(!content)continue;
   if(content.viewOnce===true||content.contextInfo?.expiration>0)throw Error("private_media");
   return {type,content,quoted,author};
  }
  return null;
 };
 const direct=pick(current,false,null);
 if(direct)return direct;
 for(const value of Object.values(current)){
  const info=value?.contextInfo;
  if(info?.quotedMessage){
   if(info.expiration>0)throw Error("private_media");
   return pick(unwrapPublicMedia(info.quotedMessage),true,info.participant);
  }
 }
 return null;
}
async function readLimitedMedia(media,download,{limit=MAX_UPLOAD_SIZE}={}){
 if(!media||!Object.hasOwn(TYPES,media.type)||typeof download!=="function")throw Error("invalid_media");
 const declared=Number(media.content?.fileLength||0);
 if(!Number.isFinite(declared)||declared<0||declared>limit)throw Error("media_size_limit");
 const stream=await download(media.content,TYPES[media.type]);
 if(!stream||typeof stream[Symbol.asyncIterator]!=="function")throw Error("invalid_media");
 const chunks=[];let size=0;
 try{
  for await(const chunk of stream){
   if(!Buffer.isBuffer(chunk)&&!ArrayBuffer.isView(chunk))throw Error("invalid_media");
   size+=chunk.byteLength;
   if(size>limit)throw Error("media_size_limit");
   chunks.push(Buffer.from(chunk));
  }
 }finally{if(typeof stream.destroy==="function")stream.destroy();}
 if(!size)throw Error("invalid_media");
 return Buffer.concat(chunks,size);
}
function catboxUrl(raw){
 if(typeof raw!=="string"||raw.length>2048)throw Error("invalid_upload_url");
 const s=raw.trim();let u;
 try{u=new URL(s);}catch{throw Error("invalid_upload_url");}
 if(/[\s\\\u0000-\u001f\u007f]/.test(s)||u.protocol!=="https:"||u.hostname!=="files.catbox.moe"||u.username||u.password||u.port||u.search||u.hash||!/^\/[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,12}$/.test(u.pathname))throw Error("invalid_upload_url");
 return u.toString();
}
function pollImageCompatible(buffer,mime){
 if(!Buffer.isBuffer(buffer)||buffer.length<16||buffer.length>2*1024*1024)return false;
 if(mime==="image/jpeg")return buffer[0]===255&&buffer[1]===216&&buffer[2]===255&&buffer[buffer.length-2]===255&&buffer[buffer.length-1]===217;
 if(mime==="image/png")return buffer.length>=33&&buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&buffer.subarray(12,16).toString()==="IHDR";
 return false;
}
module.exports={MAX_UPLOAD_SIZE,selectPublicMedia,readLimitedMedia,catboxUrl,pollImageCompatible};
