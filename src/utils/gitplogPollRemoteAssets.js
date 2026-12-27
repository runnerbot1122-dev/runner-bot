"use strict";
const https=require("node:https");
const dns=require("node:dns/promises");
const net=require("node:net");
const {MAX_IMAGE_BYTES}=require("./gitplogPollImages");
const fail=()=>Error("poll_remote_asset_unavailable");
function publicIPv4(ip){
 if(net.isIP(ip)!==4)return false;
 const [a,b,c]=ip.split(".").map(Number);
 return !(a===0||a===10||a===127||a>=224||
  (a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||
  (a===192&&(b===0||b===168||(b===88&&c===99)))||
  (a===198&&(b===18||b===19||(b===51&&c===100)))||
  (a===203&&b===0&&c===113));
}
function normalizeRemoteImageUrl(raw){
 if(typeof raw!=="string"||raw.length>2048||/[\s\\\u0000-\u001f\u007f]/.test(raw))throw fail();
 let u;try{u=new URL(raw);}catch{throw fail();}
 const host=u.hostname.toLowerCase();
 if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||net.isIP(host)||host.includes(":")||
 !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host)||
 /(?:^|\.)(?:localhost|local|internal|invalid|test|example|onion|home|lan)$/.test(host))throw fail();
 // Runner's temporary Storage URLs are bearer capabilities. Only the exact
 // generated object shape is accepted; do not allow extra query parameters.
 if(isSignedStoragePath(u)){
  const uuid="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
  const expected=new RegExp("^/storage/v1/object/sign/runner-media-private/"+uuid+"/"+uuid+"\\.(?:jpg|png)$");
  if(!/^[a-z0-9]{20}\\.supabase\\.co$/.test(host)||!expected.test(u.pathname)||
   !/^\\?token=[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$/.test(u.search))throw fail();
 }
 return u;
}
function isSignedStoragePath(u){
 return u.pathname.startsWith("/storage/v1/object/sign/");
}
function abortable(p,signal){
 if(signal.aborted)return Promise.reject(fail());
 return new Promise((resolve,reject)=>{
  const abort=()=>reject(fail());
  signal.addEventListener("abort",abort,{once:true});
  Promise.resolve(p).then(resolve,reject).finally(()=>signal.removeEventListener("abort",abort));
 });
}
function readResponse(url,ip,signal,request){
 return new Promise((resolve,reject)=>{
  let req;
  try{
   req=request(url,{method:"GET",agent:false,family:4,autoSelectFamily:false,servername:url.hostname,rejectUnauthorized:true,signal,
    lookup(host,opts,cb){
     if(host!==url.hostname)return cb(fail());
     if(opts?.all)return cb(null,[{address:ip,family:4}]);
     cb(null,ip,4);
    },
    headers:{"accept":"image/jpeg,image/png","accept-encoding":"identity","user-agent":"PollPreview/1.0"}
   },res=>{
    res.on("error",reject);
    const status=res.statusCode;
    if([301,302,303,307,308].includes(status)){
     const location=res.headers.location;res.destroy();
     return typeof location==="string"?resolve({location}):reject(fail());
    }
    const type=String(res.headers["content-type"]||"").split(";")[0].trim().toLowerCase();
    const size=res.headers["content-length"];
    if(status!==200||!["image/jpeg","image/png"].includes(type)||(res.headers["content-encoding"]&&res.headers["content-encoding"]!=="identity")||
     (size!==undefined&&(!/^\d+$/.test(String(size))||Number(size)>MAX_IMAGE_BYTES))){
     res.destroy();return reject(fail());
    }
    const chunks=[];let total=0;
    res.on("data",chunk=>{
     total+=chunk.length;
     if(total>MAX_IMAGE_BYTES){res.destroy();reject(fail());return;}
     chunks.push(chunk);
    });
    res.on("aborted",()=>reject(fail()));
    res.on("end",()=>{
     if(total<16||(size!==undefined&&total!==Number(size)))return reject(fail());
     const data=Buffer.concat(chunks,total);
     const png=data.length>=33&&data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&data.subarray(12,16).toString()==="IHDR";
     const jpeg=data[0]===255&&data[1]===216&&data[2]===255&&data[total-2]===255&&data[total-1]===217;
     if((type==="image/png"&&!png)||(type==="image/jpeg"&&!jpeg))return reject(fail());
     resolve({data});
    });
   });
   req.on("error",reject);req.end();
  }catch(e){req?.destroy();reject(e);}
 });
}
let active=0;
async function fetchRemotePollAsset(raw,{lookup=dns.lookup,request=https.request,timeoutMs=10000}={}){
 if(active>=3)throw fail();
 active++;
 const signal=AbortSignal.timeout(Math.min(10000,Math.max(1,timeoutMs)));
 try{
  let url=normalizeRemoteImageUrl(raw);
  for(let i=0;i<=3;i++){
   const addresses=await abortable(lookup(url.hostname,{all:true,family:4,verbatim:true}),signal);
   if(!Array.isArray(addresses)||!addresses.length||addresses.some(x=>x.family!==4||!publicIPv4(x.address)))throw fail();
   const result=await abortable(readResponse(url,addresses[0].address,signal,request),signal);
   if(result.data)return result.data;
   // Never follow a redirect from a signed Storage URL, nor transition a
   // public image request to a signed URL supplied by an external server.
   if(i===3||isSignedStoragePath(url))throw fail();
   url=normalizeRemoteImageUrl(new URL(result.location,url).toString());
   if(isSignedStoragePath(url))throw fail();
  }
  throw fail();
 }catch{throw fail();}finally{active--;}
}
module.exports={normalizeRemoteImageUrl,publicIPv4,fetchRemotePollAsset};
