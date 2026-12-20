"use strict";
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
let directory;
function settingsMode(env=process.env){
 const auth=env.RUNNER_AUTH_STORE||"local";
 const store=env.RUNNER_SETTINGS_STORE||(auth==="supabase"?"supabase":"local");
 if(!["local","supabase"].includes(auth)||!["local","supabase"].includes(store))throw Error("SETTINGS_STORE_INVALID");
 if(auth==="supabase"&&store!=="supabase")throw Error("SETTINGS_REMOTE_REQUIRED");
 if(store==="local")return null;
 const id=env.RUNNER_VAULT_SESSION_ID;
 if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw Error("SETTINGS_SESSION_INVALID");
 return {id,namespace:"settings:"+id};
}
function prepareSettingsStoragePath(){
 if(directory)throw Error("SETTINGS_PATH_ALREADY_PREPARED");
 directory=fs.mkdtempSync(path.join(os.tmpdir(),"runner-settings-"));
 fs.chmodSync(directory,0o700);
 return directory;
}
function getSettingsStoragePath(){
 if(!directory)throw Error("SETTINGS_PATH_NOT_PREPARED");
 return directory;
}
module.exports={prepareSettingsStoragePath,getSettingsStoragePath,settingsMode};
