"use strict";
// Read only the explicitly provisioned private file, outside the Git checkout.
// No network calls, no secret logging, no credential inheritance from the vault.
const fs=require("node:fs"),path=require("node:path");
const {readPrivateConfig}=require("./gerarlink-storage-probe.cjs");
const {createSignedMediaRuntime}=require("../src/utils/signedMediaRuntime");
function loadAltareStorageConfig(root){
 const file=path.join(root,".altare-storage.env");
 try{fs.lstatSync(file);}
 catch(e){if(e?.code==="ENOENT")return {status:"NOT_CONFIGURED",env:{}};return {status:"INVALID",env:{RUNNER_MEDIA_LINK_PROVIDER:"supabase"}};}
 try{
  const c=readPrivateConfig(file);
  const env={RUNNER_MEDIA_LINK_PROVIDER:"supabase",RUNNER_MEDIA_STORAGE_URL:c.origin,RUNNER_MEDIA_STORAGE_KEY:c.key,RUNNER_MEDIA_STORAGE_USER_ID:c.uid,RUNNER_MEDIA_STORAGE_EMAIL:c.email,RUNNER_MEDIA_STORAGE_PASSWORD:c.password};
  // Construct only; no authentication or upload during validation.
  createSignedMediaRuntime({env,post:()=>{throw Error("UNEXPECTED_NETWORK");}});
  return {status:"CONFIGURED",env};
 }catch{
  // Preserve the existing WhatsApp process startup; an invalid private config
  // must not silently switch requested private uploads to a public provider.
  return {status:"INVALID",env:{RUNNER_MEDIA_LINK_PROVIDER:"supabase"}};
 }
}
module.exports={loadAltareStorageConfig};
