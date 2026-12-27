"use strict";
// Identify only audited versions and the actual installed SDK codec.
// This is not a claim of client rendering or live delivery support.
const fs=require("node:fs");
const path=require("node:path");
function sdkVersion(baileys){
    const actual=require("@whiskeysockets/baileys");
    const entry=require.resolve("@whiskeysockets/baileys");
    const manifest=JSON.parse(fs.readFileSync(path.join(path.dirname(entry),"../package.json"),"utf8"));
    if(baileys?.proto?.Message!==actual.proto.Message)throw Error("codec_version_unverified");
    if(manifest.version==="6.7.24"&&manifest.name==="@whiskeysockets/baileys")return "6.7.24";
    if(manifest.version==="7.2.1"&&["@whiskeysockets/baileys","baileys"].includes(manifest.name))return "7.2.1";
    throw Error("codec_version_unverified");
}
// Default connection must positively identify the reviewed official factory.
// This file is deliberately excluded from the disposable import rewrite.
function exactOfficialFactory(factory){
    try{
        const actual=require("@whiskeysockets/baileys");
        return typeof factory==="function"&&(factory===actual.default||factory===actual.makeWASocket)&&Boolean(sdkVersion(actual));
    }catch{return false;}
}
module.exports={sdkVersion,exactOfficialFactory};
