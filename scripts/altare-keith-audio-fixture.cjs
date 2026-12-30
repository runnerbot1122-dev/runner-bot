"use strict";
// One fixed public-domain archival sample, not a general-purpose downloader.
const https=require("node:https");
const SAMPLE="https://www.youtube.com/watch?v=xSdHina-fTk";
const SAMPLE_ID="xSdHina-fTk";
const KEITH="https://keithhostdeploysite-a8kpl608-dc294965e2c7.herokuapp.com";
const err=code=>Object.assign(new Error(code),{code});
function request(url,maxBytes,timeout,label){
 return new Promise((resolve,reject)=>{
  const started=Date.now();
  let request,finished=false;
  const finish=(error,result)=>{
   if(finished)return;
   finished=true;clearTimeout(timer);
   if(error)reject(error);else resolve(result);
  };
  const timer=setTimeout(()=>{finish(err("TIMEOUT"));request?.destroy();},timeout);
  try{
   request=https.get(url,{agent:false,headers:{"Accept":"*/*","User-Agent":"Altare-Audio-Fixture/1.0"}},res=>{
    const status=res.statusCode||0;
    const type=String(res.headers["content-type"]||"").split(";")[0].toLowerCase();
    console.log("[AUDIO_CHECK] "+label+" HTTP="+status+" type="+(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type)?type:"unknown")+" elapsed_ms="+(Date.now()-started));
    if(status>=300&&status<400){
     try{
      if(typeof res.headers.location!=="string"||!res.headers.location)throw err("MISSING_LOCATION");
      const target=new URL(res.headers.location,url);
      const host=/^[a-z0-9.-]{1,253}$/i.test(target.hostname)?target.hostname:"unknown";
      const scheme=["http:","https:"].includes(target.protocol)?target.protocol.slice(0,-1):"other";
      console.log("[AUDIO_CHECK] REDIRECT status="+status+" host="+host+" scheme="+scheme+" credentials="+Boolean(target.username||target.password)+" custom_port="+Boolean(target.port));
      console.log("[AUDIO_CHECK] REDIRECT_NOT_FOLLOWED");
      finish(err("REDIRECT_REQUIRES_REVIEW"));
     }catch{finish(err("INVALID_REDIRECT_LOCATION"));}
     res.destroy();return;
    }
    if(status<200||status>=300){finish(err("HTTP_"+status));res.destroy();return;}
    if(Number(res.headers["content-length"])>maxBytes){finish(err("SIZE_LIMIT"));res.destroy();return;}
    const chunks=[];let bytes=0;
    res.on("data",chunk=>{bytes+=chunk.length;if(bytes>maxBytes){finish(err("SIZE_LIMIT"));res.destroy();return;}chunks.push(chunk);});
    res.on("end",()=>finish(null,{buffer:Buffer.concat(chunks),type}));
    res.on("error",e=>finish(e));
    res.on("aborted",()=>finish(err("RESPONSE_ABORTED")));
   });
   request.on("error",e=>finish(e));
  }catch(e){finish(e);}
 });
}
async function main(){
 let stage="metadata";
 console.log("[AUDIO_CHECK] START sample=NASA_APOLLO11_ARCHIVE node="+process.versions.node);
 try{
  const endpoint=new URL("/download/audio",KEITH);
  endpoint.searchParams.set("url",SAMPLE);
  const response=await request(endpoint,65536,30000,"KEITH");
  let payload;
  try{payload=JSON.parse(response.buffer.toString("utf8"));}catch{throw err("INVALID_JSON");}
  if(payload.status!==true||typeof payload.result!=="string")throw err("PROVIDER_REFUSED");
  let media;
  try{media=new URL(payload.result);}catch{throw err("INVALID_RESULT_URL");}
  if(media.protocol!=="https:"||media.hostname!=="api-cloud.my.id"||media.port||media.username||media.password||media.pathname!=="/downloader/ytmp3"||media.searchParams.get("url")!==SAMPLE_ID)throw err("UNEXPECTED_RESULT_URL");
  console.log("[AUDIO_CHECK] METADATA_OK");
  stage="media";
  await new Promise((resolve,reject)=>{
   let req;
   const timer=setTimeout(()=>{req?.destroy();reject(err("TIMEOUT"));},45000);
   req=https.request(media,{method:"GET",agent:false,headers:{"Accept":"*/*","User-Agent":"Altare-Audio-Fixture/1.0"}},res=>{
    clearTimeout(timer);
    const status=res.statusCode||0;
    const type=String(res.headers["content-type"]||"").split(";")[0].toLowerCase();
    console.log("[AUDIO_CHECK] API_CLOUD GET HTTP="+status+" type="+(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type)?type:"unknown"));
    if(status>=300&&status<400){
     try{
      if(typeof res.headers.location!=="string"||!res.headers.location)throw err("MISSING_LOCATION");
      const target=new URL(res.headers.location,media);
      const host=/^[a-z0-9.-]{1,253}$/i.test(target.hostname)?target.hostname:"unknown";
      const scheme=["http:","https:"].includes(target.protocol)?target.protocol.slice(0,-1):"other";
      console.log("[AUDIO_CHECK] REDIRECT status="+status+" host="+host+" scheme="+scheme+" credentials="+Boolean(target.username||target.password)+" custom_port="+Boolean(target.port));
      console.log("[AUDIO_CHECK] REDIRECT_NOT_FOLLOWED");
     }catch{console.log("[AUDIO_CHECK] INVALID_REDIRECT_LOCATION");}
    }
    res.destroy();resolve();
   });
   req.on("error",e=>{clearTimeout(timer);reject(e);});
   req.end();
  });
  console.log("[AUDIO_CHECK] HEADERS_ONLY_NO_MEDIA");
 }catch(e){
  const code=/^[A-Z0-9_]{1,50}$/.test(String(e?.code||""))?e.code:"UNKNOWN";
  console.log("[AUDIO_CHECK] FAIL stage="+stage+" code="+code);
 }finally{
  console.log("[AUDIO_CHECK] DONE");
 }
}
main().catch(()=>{console.error("[AUDIO_CHECK] FAILED");process.exitCode=1;});
