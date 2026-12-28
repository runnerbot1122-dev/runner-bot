"use strict";
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
async function main(){
 const sdk=require("gitplog"),{loader}=require("../src/utils/gitplogSdkProfile");
 assert.throws(()=>require.resolve("@whiskeysockets/baileys"),{code:"MODULE_NOT_FOUND"});
 assert.throws(()=>require("../src/utils/gitplogBootMode").assertLiveSdkMode({}),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
 const env={RUNNER_SDK:"gitplog",RUNNER_AUTH_STORE:"local",RUNNER_GITPLOG_PILOT_SESSION:"gitplog-candidate"};
 const selected=loader.load({sessionId:"gitplog-candidate",env,purpose:"offline"});
 assert.equal(selected.sdk,sdk);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"gitplog-single-auth-"));let socket;
 try{
  const auth=await sdk.useMultiFileAuthState(dir);
  assert.equal(auth.state.creds.registered,false);
  await auth.saveCreds();
  const reopened=await sdk.useMultiFileAuthState(dir);
  assert.equal(reopened.state.creds.registered,false);
  socket=await selected.factory({auth:reopened.state,printQRInTerminal:false,markOnlineOnConnect:false,connectTimeoutMs:3000,defaultQueryTimeoutMs:3000});
  for(const name of ["sendMessage","relayMessage","sendLocationButtonCard"])assert.equal(typeof socket[name],"function",name);
  require("../packages/runner-baileys/gitplog-menu").buildContent({title:"Candidate",subtitle:"Offline",text:"Menu",thumbnail:Buffer.from([255,216,255,224,0,4,0,0,255,217])},sdk.proto);
  console.log("SINGLE_GITPLOG_RUNTIME_OK");
 }finally{try{socket?.end?.();}finally{await fs.rm(dir,{recursive:true,force:true});}}
}
main().then(()=>process.exit(0),e=>{console.error("SINGLE_GITPLOG_PROBE_FAILED",e?.code||e?.message||"REVIEW_REQUIRED");process.exit(1);});
