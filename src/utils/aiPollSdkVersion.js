"use strict";
// Verify the identity of the actually installed SDK; never disguise Gitplog
// as a Baileys version or load an alternate provider as a fallback.
const fs=require("node:fs"),path=require("node:path");
const OFFICIAL="@whiskeysockets/baileys",GITPLOG="gitplog";
function selectedPackage(manifest=require("../../package.json")){
 const declared=[OFFICIAL,GITPLOG].filter(name=>Object.hasOwn(manifest.dependencies||{},name));
 if(declared.length!==1)throw Error("codec_version_unverified");
 return declared[0];
}
function installedIdentity(packageName){
 const actual=require(packageName),entry=require.resolve(packageName);
 let dir=path.dirname(entry);
 for(let i=0;i<6;i++){
  const p=path.join(dir,"package.json");
  if(fs.existsSync(p)){
   const manifest=JSON.parse(fs.readFileSync(p,"utf8"));
   if(manifest.name){
    const allowed=packageName===GITPLOG?manifest.name===GITPLOG&&manifest.version==="1.1.1":
      (manifest.name===OFFICIAL&&manifest.version==="6.7.24")||([OFFICIAL,"baileys"].includes(manifest.name)&&manifest.version==="7.2.1");
    if(!allowed)throw Error("codec_version_unverified");
    return {actual,version:manifest.version,packageName};
   }
  }
  const parent=path.dirname(dir);
  if(parent===dir)break;
  dir=parent;
 }
 throw Error("codec_version_unverified");
}
function sdkVersion(sdk){
 const {actual,version}=installedIdentity(selectedPackage());
 if(!actual?.proto?.Message||sdk?.proto?.Message!==actual.proto.Message)throw Error("codec_version_unverified");
 return version;
}
function exactOfficialFactory(factory){
 try{
  if(selectedPackage()!==OFFICIAL)return false;
  const {actual}=installedIdentity(OFFICIAL);
  return typeof factory==="function"&&(factory===actual.default||factory===actual.makeWASocket)&&Boolean(sdkVersion(actual));
 }catch{return false;}
}
function supportsRichCodec(sdk){return ["7.2.1","1.1.1"].includes(sdkVersion(sdk));}
module.exports={sdkVersion,exactOfficialFactory,selectedPackage,supportsRichCodec};
