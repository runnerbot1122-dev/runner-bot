"use strict";
// Runs only with synthetic data and the exact separately installed package.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const {buildContent,createGitplogMenuAdapter}=require("./gitplog-menu");
async function main(){
 const sdk=await import("gitplog");
 const thumbnail=Buffer.from([255,216,255,224,0,4,0,0,255,217]); // codec fixture, not a rendered JPEG
 const input={title:"Offline menu",subtitle:"Synthetic",text:"Choose",thumbnail};
 buildContent(input,sdk.proto);
 console.log("GITPLOG_MENU_CODEC_OK");
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"gitplog-menu-"));
 let socket;
 try{
  const auth=await sdk.useMultiFileAuthState(dir);
  assert.equal(auth.state.creds.registered,false);
  socket=await (sdk.makeWASocket||sdk.default)({auth:auth.state,printQRInTerminal:false,markOnlineOnConnect:false,connectTimeoutMs:3000,defaultQueryTimeoutMs:3000});
  const adapter=createGitplogMenuAdapter(socket,{verified:true});
  console.log("GITPLOG_LOCATION_BUTTON_HELPER",adapter.available?"PRESENT":"ABSENT");
  if(!adapter.available)throw Error("GITPLOG_MENU_HELPER_MISSING");
  console.log("GITPLOG_MENU_INTERFACE_OK; offline only; no message sent");
 }finally{try{socket?.end?.();}finally{await fs.rm(dir,{recursive:true,force:true});}}
}
main().then(()=>process.exit(0),e=>{console.error("MENU_PROBE_FAILED",e?.message==="GITPLOG_MENU_HELPER_MISSING"?e.message:"REVIEW_REQUIRED");process.exit(1);});
