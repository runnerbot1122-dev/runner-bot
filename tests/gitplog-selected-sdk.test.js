"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {sdkVersion,exactOfficialFactory,selectedPackage,supportsRichCodec}=require("../src/utils/aiPollSdkVersion");
test("selected SDK identity is real and rejects mixed or undeclared providers",()=>{
 const name=selectedPackage(),sdk=require(name);
 assert.ok(["@whiskeysockets/baileys","gitplog"].includes(name));
 assert.equal(sdkVersion(sdk),require("../package-lock.json").packages["node_modules/"+name].version);
 assert.equal(supportsRichCodec(sdk),true);
 assert.equal(exactOfficialFactory(sdk.default||sdk.makeWASocket),name==="@whiskeysockets/baileys");
 assert.throws(()=>sdkVersion({proto:{Message:{}}}),/codec_version_unverified/);
 assert.throws(()=>selectedPackage({dependencies:{"@whiskeysockets/baileys":"7.2.1",gitplog:"1.1.1"}}),/codec_version_unverified/);
 assert.throws(()=>selectedPackage({dependencies:{}}),/codec_version_unverified/);
});
