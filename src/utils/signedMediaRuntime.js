"use strict";
// Explicit opt-in. No service-role key, public bucket, automatic fallback or account creation.
const {createSignedMediaStorage}=require("./signedMediaStorage");
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
function createSignedMediaRuntime({env=process.env,post,now=Date.now}={}){
 if(env.RUNNER_MEDIA_LINK_PROVIDER!=="supabase")return null;
 const projectUrl=env.RUNNER_MEDIA_STORAGE_URL,publishableKey=env.RUNNER_MEDIA_STORAGE_KEY;
 const email=env.RUNNER_MEDIA_STORAGE_EMAIL,password=env.RUNNER_MEDIA_STORAGE_PASSWORD,expectedUser=env.RUNNER_MEDIA_STORAGE_USER_ID;
 if(typeof post!=="function"||typeof email!=="string"||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||
 typeof password!=="string"||password.length<16||password.length>256||typeof expectedUser!=="string"||!UUID.test(expectedUser))throw Error("storage_configuration_invalid");
 let cached=null,pending=null;
 async function authenticate(){
  let response;
  try{response=await post(projectUrl+"/auth/v1/token?grant_type=password",{email,password},{headers:{apikey:publishableKey,"Content-Type":"application/json"},timeout:15000,maxRedirects:0,maxContentLength:32768,maxBodyLength:4096});}
  catch{throw Error("storage_auth_failed");}
  const data=response?.data,token=data?.access_token,expires=data?.expires_in;
  if(data?.user?.id!==expectedUser||typeof token!=="string"||token.length>8192||!JWT.test(token)||!Number.isInteger(expires)||expires<90||expires>86400)throw Error("storage_auth_invalid");
  cached={session:Object.freeze({userId:expectedUser,accessToken:token}),until:now()+Math.min(expires-60,900)*1000};
  return cached.session;
 }
 async function getSession(){
  if(cached&&cached.until>now())return cached.session;
  if(!pending)pending=authenticate().finally(()=>{pending=null;});
  return pending;
 }
 const adapter=createSignedMediaStorage({projectUrl,publishableKey,getSession,post});
 let attempts=[];
 return Object.freeze({async uploadImage(bytes,mime){
  const t=now();attempts=attempts.filter(x=>x>t-3600000);
  if(attempts.length>=10)throw Error("storage_pilot_quota");
  attempts.push(t);
  return adapter.uploadImage(bytes,mime);
 }});
}
module.exports={createSignedMediaRuntime};
