"use strict";
// Independent application preparation for media poll options. No SDK import,
// network, filesystem, upload, or send. Only a trusted local asset resolver.
const {validateAdvancedPoll,sendContent}=require("./aiAdvancedPolls");
const MAX_IMAGE_BYTES=2*1024*1024,MAX_TOTAL_BYTES=6*1024*1024;
const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
function imageFormat(buf){
 if(!Buffer.isBuffer(buf)||buf.length<16||buf.length>MAX_IMAGE_BYTES)throw Error("invalid_poll_image");
 if(buf.subarray(0,8).equals(PNG)&&buf.subarray(12,16).toString("ascii")==="IHDR"&&buf.length>=33)return "png";
 if(buf[0]===255&&buf[1]===216&&buf[2]===255&&buf[buf.length-2]===255&&buf[buf.length-1]===217)return "jpeg";
 throw Error("invalid_poll_image");
}
async function prepareImagePoll(input,{resolveAsset,now=Date.now}={}){
 if(!input||Object.getPrototypeOf(input)!==Object.prototype||!Array.isArray(input.values)||input.values.length<2||input.values.length>8)throw Error("invalid_poll");
 if(typeof resolveAsset!=="function")throw Error("poll_asset_resolver_required");
 const options=Array.from(input.values,value=>{
  if(typeof value==="string")return {name:value};
  if(!value||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).length!==2||!Object.hasOwn(value,"name")||!Object.hasOwn(value,"imageId")||typeof value.imageId!=="string"||!(/^[A-Za-z0-9_-]{1,64}$/).test(value.imageId))throw Error("invalid_poll_image_option");
  return {name:value.name,imageId:value.imageId};
 });
 if(!options.some(o=>o.imageId))throw Error("poll_image_required");
 const validated=validateAdvancedPoll({...input,values:options.map(o=>o.name)},{now});
 let total=0;
 const values=[];
 for(let i=0;i<options.length;i++){
  const o=options[i],name=validated.values[i];
  if(!o.imageId){values.push(name);continue;}
  // Asset resolution belongs to the caller's authenticated, approved media store.
  // Raw URLs, file paths, and arbitrary SDK objects are never accepted here.
  const image=await resolveAsset(o.imageId);
  imageFormat(image);
  total+=image.length;
  if(total>MAX_TOTAL_BYTES)throw Error("poll_image_total_limit");
  values.push({name,image:Buffer.from(image)});
 }
 const content=sendContent(validated,{now});
 return {poll:{...content.poll,values}};
}
module.exports={prepareImagePoll,MAX_IMAGE_BYTES,MAX_TOTAL_BYTES};
