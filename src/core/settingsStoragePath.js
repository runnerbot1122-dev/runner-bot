"use strict";
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
let directory;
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
module.exports={prepareSettingsStoragePath,getSettingsStoragePath};
