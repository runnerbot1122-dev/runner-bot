"use strict";
// Health-only rehearsal: no SDK import in the network-enabled server.
const http=require("node:http");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const root=__dirname;
const metadataOnly=fs.existsSync(path.join(root,"health-only.json"));
const expected="1.1.1";
const sha="sha512-LgJcyWAKMWGxaxGt7D6pouAbawNWp4N9aYuHrgCQ7ys8vPtbjiKz+/F8cb92UjLVu0PToRTJzv+v4SZa6V3W6Q==";
function assertSafeEnvironment(env){
 for(const name of Object.keys(env)){
  if(/^(RUNNER_AUTH_STORE|SESSION_VAULT_KEY|SUPABASE_|DATABASE_URL|GITPLOG_.*(?:PHONE|TOKEN|AUTH|SESSION)|WHATSAPP_)/i.test(name))throw Error("PRIVATE_ENVIRONMENT_REFUSED");
 }
}
function verifyBuild(){
 const lock=JSON.parse(fs.readFileSync(path.join(root,"package-lock.json"),"utf8"));
 const sdk=lock.packages?.["node_modules/gitplog"];
 if(metadataOnly){
  const metadata=JSON.parse(fs.readFileSync(path.join(root,"health-only.json"),"utf8"));
  if(sdk?.version!==expected||sdk.integrity!==sha||metadata.sdkRuntime!==false||fs.existsSync(path.join(root,"node_modules/gitplog")))throw Error("HEALTH_ONLY_BUILD_REFUSED");
  return;
 }
 const manifest=JSON.parse(fs.readFileSync(path.join(root,"node_modules/gitplog/package.json"),"utf8"));
 const receipt=JSON.parse(fs.readFileSync(path.join(root,"build-check.json"),"utf8"));
 const digest=crypto.createHash("sha256").update(fs.readFileSync(path.join(root,"package-lock.json"))).digest("hex");
 if(sdk?.version!==expected||sdk.integrity!==sha||manifest.name!=="gitplog"||manifest.version!==expected||receipt.offlineImport!==true||receipt.lockSha256!==digest)throw Error("BUILD_NOT_VERIFIED");
}
function start(env=process.env){
 assertSafeEnvironment(env);
 verifyBuild();
 const port=Number(env.PORT||8080);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error("INVALID_PORT");
 const status=Object.freeze({status:"ready",service:"runner-gitplog-homologation",sdkVersion:expected,mode:metadataOnly?"health-only":"offline-build-check",sdkInstalled:!metadataOnly,pairing:"disabled",whatsappConnection:false,tableRendering:"unverified",credit:"Based on @gitplog/GO by Gitplog"});
 const server=http.createServer((req,res)=>{
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="GET"||!["/","/health","/ready"].includes(req.url)){res.writeHead(404);res.end(JSON.stringify({status:"not_found"}));return;}
  res.writeHead(200);res.end(JSON.stringify(status));
 });
 server.requestTimeout=5000;
 server.headersTimeout=5000;
 server.listen(port,"0.0.0.0",()=>console.log("GITPLOG_HOMOLOGATION_READY"));
 return server;
}
if(require.main===module){try{start()}catch(e){console.error("HOMOLOGATION_START_REFUSED");process.exitCode=1;}}
module.exports={assertSafeEnvironment,verifyBuild,start};
