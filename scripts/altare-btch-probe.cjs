"use strict";
// Read-only registry and connectivity probe. No dependency installation,
// package execution, WhatsApp credentials, or media acquisition.
const {createHash}=require("node:crypto");
const {timingSafeEqual}=require("node:crypto");
const NAME="btch-downloader",VERSION="6.4.0";
const REGISTRY="https://registry.npmjs.org";
const TARBALL=REGISTRY+"/"+NAME+"/-/"+NAME+"-"+VERSION+".tgz";
const log=s=>console.log("[BTCH PROBE] "+s);
const fail=code=>Object.assign(Error(code),{code});
async function readBounded(res,limit){
 if(!res.ok||!res.body){await res.body?.cancel();throw fail("HTTP_"+res.status);}
 const reader=res.body.getReader();let size=0;const chunks=[];
 try{
  while(true){const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;if(size>limit)throw fail("RESPONSE_TOO_LARGE");chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks,size);
 }finally{await reader.cancel().catch(()=>{});}
}
function validateMetadata(meta){
 if(meta?.name!==NAME||meta.version!==VERSION)throw fail("VERSION_MISMATCH");
 if(meta.dist?.tarball!==TARBALL)throw fail("UNEXPECTED_TARBALL");
 const m=/^sha512-([A-Za-z0-9+/]+={0,2})$/.exec(meta.dist?.integrity||"");
 if(!m)throw fail("INTEGRITY_MISSING");
 const digest=Buffer.from(m[1],"base64");
 if(digest.length!==64)throw fail("INTEGRITY_INVALID");
 return digest;
}
async function main(){
 log("START");
 if(Number(process.versions.node.split(".")[0])<20)throw fail("NODE_UNSUPPORTED");
 log("NODE="+process.versions.node);
 const get=uri=>fetch(uri,{redirect:"error",signal:AbortSignal.timeout(30000),headers:{Accept:"application/json, application/octet-stream"}});
 const meta=JSON.parse((await readBounded(await get(REGISTRY+"/"+NAME+"/"+VERSION),1024*1024)).toString("utf8"));
 const digest=validateMetadata(meta);
 log("REGISTRY_OK VERSION="+VERSION);
 log("DEPENDENCY_COUNT="+Object.keys(meta.dependencies||{}).length);
 log("INSTALL_SCRIPTS="+(["preinstall","install","postinstall","prepare"].some(k=>typeof meta.scripts?.[k]==="string")?"PRESENT":"NONE"));
 const bytes=await readBounded(await get(TARBALL),16*1024*1024);
 const hash=createHash("sha512").update(bytes).digest();
 if(!timingSafeEqual(hash,digest))throw fail("TARBALL_INTEGRITY_MISMATCH");
 log("PACKAGE_INTEGRITY_OK BYTES="+bytes.length);
 // Documentation host is checked only for HTTPS reachability, not download API.
 try{
  const res=await fetch("https://btch.foo.ng/",{redirect:"error",signal:AbortSignal.timeout(15000)});
  log("DOCS_HTTP="+res.status);await res.body?.cancel();
 }catch{log("DOCS_HTTP=UNAVAILABLE");}
 log("SDK_EXECUTION=NOT_TESTED");
 log("MEDIA_REQUEST=SKIPPED");
 log("RESULT=REGISTRY_PACKAGE_VERIFIED");
 log("END");
}
if(require.main===module)main().catch(e=>{log("RESULT=FAILED CODE="+(typeof e.code==="string"&&/^[A-Z0-9_]{1,60}$/.test(e.code)?e.code:"PROBE_FAILED"));process.exitCode=1;});
module.exports={validateMetadata,readBounded};
