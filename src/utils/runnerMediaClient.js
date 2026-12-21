"use strict";
const {createHash,timingSafeEqual}=require("node:crypto");
const {setTimeout:sleep}=require("node:timers/promises");
const TRACK=/^local-library:[a-f0-9]{64}$/;
const JOB=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const MIME={mp3:"audio/mpeg",mp4:"video/mp4"};
const MAX_BYTES=50*1024*1024;
class MediaError extends Error {
 constructor(code,status=0){super(code);this.code=code;this.status=status;}
}
function baseUrl(value){
 let u;try{u=new URL(value);}catch{throw new MediaError("CONFIG");}
 if(!["http:","https:"].includes(u.protocol)||u.username||u.password||u.search||u.hash||u.pathname!=="/"||
   !(/^[a-z0-9-]+\.railway\.internal$/i.test(u.hostname)||["localhost","127.0.0.1","[::1]"].includes(u.hostname)||(u.protocol==="https:"&&!u.port&&/^[a-z0-9-]+\.up\.railway\.app$/i.test(u.hostname))))throw new MediaError("CONFIG");
 return u.origin;
}
async function boundedBody(response,max){
 const raw=response.headers.get("content-length");
 const n=raw===null?null:Number(raw);
 if(n!==null&&(!Number.isSafeInteger(n)||n<0||n>max)){await response.body?.cancel().catch(()=>{});throw new MediaError("SIZE");}
 if(!response.body)throw new MediaError("EMPTY");
 const reader=response.body.getReader();const chunks=[];let total=0,done=false;
 try{
   while(true){const part=await reader.read();if(part.done){done=true;break;}total+=part.value.byteLength;if(total>max)throw new MediaError("SIZE");chunks.push(Buffer.from(part.value));}
   if(!total||(n!==null&&n!==total))throw new MediaError("SIZE");
   return Buffer.concat(chunks,total);
 }finally{if(!done)await reader.cancel().catch(()=>{});reader.releaseLock();}
}
function createClient({url=process.env.RUNNER_MEDIA_URL,key=process.env.RUNNER_MEDIA_API_KEY,fetchImpl=globalThis.fetch,delay=sleep,pollMs=5000,maxPolls=5,maxBytes=MAX_BYTES}={}){
 const base=baseUrl(url);
 if(typeof key!=="string"||key.length<32||/\s/.test(key))throw new MediaError("CONFIG");
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>MAX_BYTES||!Number.isSafeInteger(maxPolls)||maxPolls<1||maxPolls>5)throw new MediaError("CONFIG");
 async function request(path,{method="GET",body,expected=200,binary=false,timeoutMs=binary?60000:20000}={}){
   let response;
   try{
     response=await fetchImpl(base+path,{method,headers:{"x-api-key":key,Accept:binary?"application/octet-stream":"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(timeoutMs)});
     if(response.status!==expected){await response.body?.cancel().catch(()=>{});throw new MediaError("HTTP_"+response.status,response.status);}
     return binary?response:JSON.parse((await boundedBody(response,1024*1024)).toString("utf8"));
   }catch(e){throw e instanceof MediaError?e:new MediaError("NETWORK_OR_RESPONSE");}
 }
 async function search(q){
   if(typeof q!=="string"||!q.trim()||q.trim().length>200)throw new MediaError("QUERY");
   const data=await request("/v1/library?"+new URLSearchParams({q:q.trim()}));
   return parseTracks(data,5);
 }
 async function resolveQuery(q){
   if(typeof q!=="string"||!q.trim()||q.length>200||/[\x00-\x1f\x7f]/.test(q))throw new MediaError("QUERY");
   const data=await request("/v1/library/resolve",{method:"POST",body:{q:q.trim()},timeoutMs:205000});
   return parseTracks(data,1);
 }
 async function resolveExternal(link){
   const match=typeof link==='string' && /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(link);
   if(!match)throw new MediaError("QUERY");
   const data=await request("/v1/library/external",{method:"POST",body:{videoId:match[1]},timeoutMs:90000});
   const tracks=parseTracks(data,1);
   if(!tracks.length && data.reason==="UNMAPPED_VIDEO")throw new MediaError("UNMAPPED_VIDEO");
   return tracks;
 }
 function parseTracks(data,limit){
   if(!Array.isArray(data.results)||data.results.length>limit)throw new MediaError("RESPONSE");
   return data.results.map(t=>{
     if(!TRACK.test(t?.id)||typeof t.title!=="string"||!t.title.trim()||!Array.isArray(t.formats)||!t.formats.length||!t.formats.every(f=>Object.hasOwn(MIME,f)))throw new MediaError("RESPONSE");
     return {id:t.id,title:t.title.slice(0,200),artist:typeof t.artist==="string"?t.artist.slice(0,160):"Autor não informado",formats:[...new Set(t.formats)],duration_ms:Number.isFinite(t.duration_ms)&&t.duration_ms>=0?t.duration_ms:null};
   });
 }
 async function metadata(q){
   if(typeof q!=="string"||!q.trim()||q.trim().length>200)throw new MediaError("QUERY");
   const data=await request("/v1/search?"+new URLSearchParams({q:q.trim(),limit:"3"}));
   if(!Array.isArray(data.results))throw new MediaError("RESPONSE");
   return data.results.slice(0,3).filter(t=>typeof t?.title==="string").map(t=>({title:t.title.slice(0,200),artist:typeof t.artist==="string"?t.artist.slice(0,160):""}));
 }
 async function youtubeMetadata(q){
   if(typeof q!=="string"||!q.trim()||q.trim().length>200)throw new MediaError("QUERY");
   const data=await request("/v1/catalog/youtube?"+new URLSearchParams({q:q.trim(),limit:"1"}));
   if(data.source!=="YouTube"||!Array.isArray(data.results)||data.results.length>1)throw new MediaError("RESPONSE");
   return data.results.map(t=>{
     const match=typeof t?.id==="string"&&/^youtube:video:([A-Za-z0-9_-]{11})$/.exec(t.id);
     if(!match||t.source!=="YouTube"||t.delivery_available!==false||typeof t.title!=="string"||!t.title.trim())throw new MediaError("RESPONSE");
     const link="https://www.youtube.com/watch?v="+match[1];
     if(t.external_url!==link)throw new MediaError("RESPONSE");
     return {id:match[1],title:t.title.replace(/[\x00-\x1f\x7f]/g," ").slice(0,200),artist:typeof t.channel==="string"?t.channel.replace(/[\x00-\x1f\x7f]/g," ").slice(0,160):"",link,source:"YouTube",duration_ms:Number.isSafeInteger(t.duration_ms)&&t.duration_ms>=0?t.duration_ms:null,thumbnail:"https://i.ytimg.com/vi/"+match[1]+"/hqdefault.jpg"};
   });
 }
 function checkedJob(data,format,id){
   const j=data?.job;
   if(!JOB.test(j?.id)||j.format!==format||(id&&j.id!==id)||!["queued","processing","completed","failed","cancelled"].includes(j.state))throw new MediaError("RESPONSE");
   return j;
 }
 async function convert(trackId,format){
   if(!TRACK.test(trackId)||!Object.hasOwn(MIME,format))throw new MediaError("QUERY");
   // A POST with an ambiguous response is never retried automatically.
   let j=checkedJob(await request("/v1/media/jobs/library",{method:"POST",body:{trackId,format},expected:202}),format);
   const id=j.id;
   for(let i=0;["queued","processing"].includes(j.state)&&i<maxPolls;i++){
     await delay(pollMs);
     j=checkedJob(await request("/v1/media/jobs/"+id),format,id);
   }
   if(j.state!=="completed"||j.result?.available!==true)throw new MediaError(["queued","processing"].includes(j.state)?"PENDING":"JOB_FAILED");
   const response=await request("/v1/media/jobs/"+id+"/download",{binary:true});
   try{
     const type=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
     const sha=response.headers.get("x-content-sha256");
     if(type!==MIME[format]||!SHA.test(sha||""))throw new MediaError("INTEGRITY");
     const bytes=await boundedBody(response,maxBytes);
     const actual=createHash("sha256").update(bytes).digest();
     if(!timingSafeEqual(actual,Buffer.from(sha,"hex")))throw new MediaError("INTEGRITY");
     return {buffer:bytes,mimetype:type,format};
   }catch(e){await response.body?.cancel().catch(()=>{});throw e instanceof MediaError?e:new MediaError("DOWNLOAD_FAILED");}
 }
 async function downloadAudio(videoId){
   if(typeof videoId!=="string"||!/^[A-Za-z0-9_-]{11}$/.test(videoId))throw new MediaError("QUERY");
   const response=await request("/v1/media/audio",{method:"POST",body:{videoId},binary:true,timeoutMs:150000});
   try{
     const type=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
     const sha=response.headers.get("x-content-sha256");
     if(type!==MIME.mp3||!SHA.test(sha||""))throw new MediaError("INTEGRITY");
     const bytes=await boundedBody(response,Math.min(maxBytes,12*1024*1024));
     if(!timingSafeEqual(createHash("sha256").update(bytes).digest(),Buffer.from(sha,"hex")))throw new MediaError("INTEGRITY");
     return {buffer:bytes,mimetype:type,format:"mp3"};
   }catch(e){await response.body?.cancel().catch(()=>{});throw e instanceof MediaError?e:new MediaError("DOWNLOAD_FAILED");}
 }
 return {search,metadata,youtubeMetadata,resolveExternal,resolveQuery,convert,downloadAudio};
}
module.exports={createClient,MediaError};
