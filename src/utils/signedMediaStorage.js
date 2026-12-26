"use strict";
// Experimental, unbound storage adapter. Caller supplies a scoped authenticated
// session; never reuse a service-role key or upload to a public bucket.
const {randomUUID}=require("node:crypto");
const {pollImageCompatible}=require("./publicMediaLink");
const BUCKET="runner-media-private",TTL=3600;
function createSignedMediaStorage({projectUrl,publishableKey,getSession,post,uuid=randomUUID}={}){
 if(typeof projectUrl!=="string"||!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(projectUrl)||
 typeof publishableKey!=="string"||!/^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(publishableKey)||
 typeof getSession!=="function"||typeof post!=="function")throw Error("storage_configuration_invalid");
 const base=projectUrl+"/storage/v1";
 return Object.freeze({async uploadImage(bytes,mime){
  if(!pollImageCompatible(bytes,mime))throw Error("storage_image_invalid");
  const session=await getSession();
  const user=session?.userId,token=session?.accessToken;
  if(typeof user!=="string"||! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(user)||
   typeof token!=="string"||token.length>8192||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error("storage_session_invalid");
  const id=uuid();
  if(typeof id!=="string"||! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))throw Error("storage_object_invalid");
  const object=BUCKET+"/"+user+"/"+id+(mime==="image/png"?".png":".jpg");
  const headers={apikey:publishableKey,Authorization:"Bearer "+token};
  const options={timeout:20000,maxRedirects:0,maxContentLength:8192,maxBodyLength:2*1024*1024+1024};
  // No automatic provider fallback or retry: delivery may be uncertain.
  try{await post(base+"/object/"+object,bytes,{...options,headers:{...headers,"Content-Type":mime,"x-upsert":"false"}});}
  catch{throw Error("storage_upload_failed");}
  let result;
  try{result=await post(base+"/object/sign/"+object,{expiresIn:TTL},{...options,headers:{...headers,"Content-Type":"application/json"}});}
  catch{throw Error("storage_sign_failed");}
  const relative=result?.data?.signedURL;
  const prefix="/object/sign/"+object+"?token=";
  if(typeof relative!=="string"||relative.length>8192||!relative.startsWith(prefix)||
   !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(relative.slice(prefix.length)))throw Error("storage_signed_url_invalid");
  return Object.freeze({url:base+relative,expiresIn:TTL});
 }});
}
module.exports={createSignedMediaStorage};
