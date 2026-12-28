"use strict";
const fs=require("node:fs"),path=require("node:path");
function assertRegisteredAuth(relative,{root=process.cwd()}={}){
 if(relative!=="src/sessions/local-session-nova")throw Error("GITPLOG_SESSION_MISMATCH");
 let dir=path.resolve(root);
 for(const part of relative.split("/")){
  dir=path.join(dir,part);
  const s=fs.lstatSync(dir);
  if(!s.isDirectory()||s.isSymbolicLink())throw Error("GITPLOG_LOCAL_AUTH_INVALID");
 }
 const file=path.join(dir,"creds.json");
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.size<1||s.size>1048576)throw Error("GITPLOG_LOCAL_AUTH_INVALID");
  const creds=JSON.parse(fs.readFileSync(fd,"utf8"));
  if(creds.registered!==true||!creds.me||!creds.noiseKey||!creds.signedIdentityKey||!creds.signedPreKey)throw Error("GITPLOG_LOCAL_AUTH_INVALID");
  return true;
 }finally{fs.closeSync(fd);}
}
module.exports={assertRegisteredAuth};
