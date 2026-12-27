"use strict";
// Standalone synthetic probe: no WhatsApp session, no persistent credentials.
// Run with Node 18+ in an interactive terminal. Args: project URL, publishable key, expected user UUID.
const {randomUUID}=require("node:crypto");
const {deflateSync}=require("node:zlib");
const {Writable}=require("node:stream");
const readline=require("node:readline/promises");
const assert=require("node:assert/strict");
function png(){
 const chunk=(name,data)=>{
  const body=Buffer.concat([Buffer.from(name),data]);let c=0xffffffff;
  for(const x of body){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}
  const n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(data.length);crc.writeUInt32BE((c^0xffffffff)>>>0);
  return Buffer.concat([n,body,crc]);
 };
 const ih=Buffer.alloc(13);ih.writeUInt32BE(2,0);ih.writeUInt32BE(2,4);ih[8]=8;ih[9]=2;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",ih),chunk("IDAT",deflateSync(Buffer.from([0,20,90,160,20,90,160,0,20,90,160,20,90,160]))),chunk("IEND",Buffer.alloc(0))]);
}
const validUUID=x=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const validToken=x=>typeof x==="string"&&x.length<=8192&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);
async function bounded(response,limit=32768){
 const reader=response.body?.getReader();if(!reader)return Buffer.alloc(0);
 const parts=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limit)throw Error("RESPONSE_LIMIT");parts.push(Buffer.from(value));}}
 finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(parts,n);
}
async function run({origin,key,uid,email,password,request=fetch,report=console.log}){
 if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(origin)||!/^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(key)||!validUUID(uid)||typeof email!=="string"||!email.includes("@")||typeof password!=="string"||!password.length||password.length>256)throw Error("CONFIG_INVALID");
 const base=origin+"/storage/v1",bucket="runner-media-private",path=uid+"/"+randomUUID()+".png",obj=bucket+"/"+path;
 const bytes=png();let headers,uploaded=false,stage="AUTH";
 const call=(url,method,headers,body)=>request(url,{method,headers,body,redirect:"error",signal:AbortSignal.timeout(20000)});
 function requireOK(r){if(!r.ok)throw Error("HTTP_"+r.status);}
 try{
  let r=await call(origin+"/auth/v1/token?grant_type=password","POST",{apikey:key,"Content-Type":"application/json"},JSON.stringify({email,password}));
  requireOK(r);
  const data=JSON.parse((await bounded(r)).toString("utf8"));
  if(data?.user?.id!==uid||!validToken(data.access_token))throw Error("AUTH_IDENTITY_INVALID");
  headers={apikey:key,Authorization:"Bearer "+data.access_token};
  report("AUTH_OK");
  stage="UPLOAD";r=await call(base+"/object/"+obj,"POST",{...headers,"Content-Type":"image/png","x-upsert":"false"},bytes);
  requireOK(r);uploaded=true;await bounded(r);report("UPLOAD_OK");
  stage="UNSIGNED_ACCESS";r=await call(base+"/object/public/"+obj,"GET",{},undefined);
  if(![400,401,403,404].includes(r.status))throw Error("UNSIGNED_ACCESS_UNEXPECTED_"+r.status);
  await bounded(r);report("UNSIGNED_ACCESS_DENIED");
  stage="SIGN";r=await call(base+"/object/sign/"+obj,"POST",{...headers,"Content-Type":"application/json"},JSON.stringify({expiresIn:3600}));
  requireOK(r);const relative=JSON.parse((await bounded(r)).toString("utf8")).signedURL;
  const prefix="/object/sign/"+obj+"?token=";
  if(typeof relative!=="string"||!relative.startsWith(prefix)||!validToken(relative.slice(prefix.length)))throw Error("SIGNED_URL_INVALID");
  report("SIGNED_URL_OK");
  stage="DOWNLOAD";r=await call(base+relative,"GET",{},undefined);requireOK(r);
  assert.ok((await bounded(r,4096)).equals(bytes),"SYNTHETIC_BYTES_DIFFER");report("SIGNED_DOWNLOAD_BYTES_OK");
 }catch(e){report("PROBE_FAILED "+stage+" "+(/^HTTP_[1-5][0-9]{2}$|^AUTH_IDENTITY_INVALID$|^SIGNED_URL_INVALID$|^UNSIGNED_ACCESS_UNEXPECTED_[0-9]{3}$|^SYNTHETIC_BYTES_DIFFER$|^RESPONSE_LIMIT$/.test(e?.message)?e.message:"TRANSPORT_OR_RESPONSE_ERROR"));throw Error("PROBE_FAILED");}
 finally{
  if(uploaded){
   try{
    let r=await call(base+"/object/"+bucket,"DELETE",{...headers,"Content-Type":"application/json"},JSON.stringify({prefixes:[path]}));requireOK(r);await bounded(r);
    r=await call(base+"/object/authenticated/"+obj,"GET",headers,undefined);
    if(![400,403,404].includes(r.status))throw Error("CLEANUP_NOT_VERIFIED");
    await bounded(r);report("CLEANUP_OK");
   }catch{report("CLEANUP_FAILED: synthetic object may remain");throw Error("CLEANUP_FAILED");}
  }
 }
 report("RUNNER_STORAGE_PROBE_OK");
}
// Keep the config beside the launcher, outside the cloned Git checkout.
// Fail closed on permissions; never print or persist a secret.
function readPrivateConfig(file=require("node:path").join(__dirname,".altare-storage.env")){
 const fs=require("node:fs"),{parseEnv}=require("node:util");
 let fd;
 try{
  fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.size<1||st.size>8192||(st.mode&0o077)!==0)throw Error("PRIVATE_CONFIG_INVALID");
  const bytes=Buffer.alloc(st.size+1);let n=0;
  while(n<bytes.length){const count=fs.readSync(fd,bytes,n,bytes.length-n,null);if(!count)break;n+=count;}
  if(n!==st.size)throw Error("PRIVATE_CONFIG_INVALID");
  const env=parseEnv(bytes.subarray(0,n).toString("utf8"));
  bytes.fill(0);
  const keys=["RUNNER_MEDIA_STORAGE_URL","RUNNER_MEDIA_STORAGE_KEY","RUNNER_MEDIA_STORAGE_USER_ID","RUNNER_MEDIA_STORAGE_EMAIL","RUNNER_MEDIA_STORAGE_PASSWORD"];
  if(Object.keys(env).some(k=>!keys.includes(k))||keys.some(k=>!env[k]))throw Error("PRIVATE_CONFIG_INVALID");
  return {origin:env.RUNNER_MEDIA_STORAGE_URL,key:env.RUNNER_MEDIA_STORAGE_KEY,uid:env.RUNNER_MEDIA_STORAGE_USER_ID,email:env.RUNNER_MEDIA_STORAGE_EMAIL,password:env.RUNNER_MEDIA_STORAGE_PASSWORD};
 }catch{throw Error("PRIVATE_CONFIG_INVALID");}
 finally{if(fd!==undefined)fs.closeSync(fd);}
}
async function main(){
 if(process.argv.length===3&&process.argv[2]==="--private-file"){
  return run(readPrivateConfig());
 }
 const [origin,key,uid]=process.argv.slice(2);
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error("INTERACTIVE_TERMINAL_REQUIRED");
 let hidden=false;
 const output=new Writable({write(chunk,encoding,done){if(!hidden)process.stdout.write(chunk,encoding);done();}});
 const rl=readline.createInterface({input:process.stdin,output,terminal:true});
 let email,password;
 try{email=(await rl.question("E-mail do usuario exclusivo: ")).trim();
 process.stdout.write("Senha (oculta): ");hidden=true;password=await rl.question("");hidden=false;process.stdout.write("\n");}
 finally{rl.close();}
 await run({origin,key,uid,email,password});
}
module.exports={run,png,readPrivateConfig};
if(require.main===module)main().catch(e=>{console.log("TESTE_NAO_APROVADO",["CONFIG_INVALID","PRIVATE_CONFIG_INVALID","INTERACTIVE_TERMINAL_REQUIRED","PROBE_FAILED","CLEANUP_FAILED"].includes(e?.message)?e.message:"ERROR");process.exitCode=1;});
