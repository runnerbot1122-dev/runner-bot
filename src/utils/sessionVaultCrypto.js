"use strict";
const {randomBytes,createCipheriv,createDecipheriv,createHmac,hkdfSync}=require("node:crypto");

const MAX_PLAINTEXT=3*1024*1024-128;
const MAX_ENVELOPE=4194304;
const SLOT=/^[a-f0-9]{64}$/;
function fail(code){return Object.assign(new Error(code),{code});}
function createVaultCrypto(secret){
 if(typeof secret!=="string"||!/^[a-fA-F0-9]{64}$/.test(secret))throw fail("VAULT_KEY_INVALID");
 const root=Buffer.from(secret,"hex");
 const derive=label=>Buffer.from(hkdfSync("sha256",root,Buffer.from("runner-vault-v1"),Buffer.from(label),32));
 const enc=derive("encryption"),names=derive("slot-identifiers");
 root.fill(0);
 function slot(namespace){
   if(typeof namespace!=="string"||!namespace||namespace.length>256||/[\x00-\x1f\x7f]/.test(namespace))throw fail("VAULT_SLOT_INVALID");
   return createHmac("sha256",names).update(namespace).digest("hex");
 }
 function aad(id,revision){
   if(!SLOT.test(id)||!Number.isSafeInteger(revision)||revision<1||revision>2147483647)throw fail("VAULT_CONTEXT_INVALID");
   return Buffer.from("runner-vault:v1:"+id+":"+revision);
 }
 function seal(id,revision,bytes){
   if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_PLAINTEXT)throw fail("VAULT_SIZE");
   const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",enc,iv);
   cipher.setAAD(aad(id,revision));
   const data=Buffer.concat([cipher.update(bytes),cipher.final()]);
   return Buffer.concat([Buffer.from([1]),iv,cipher.getAuthTag(),data]).toString("base64");
 }
 function open(id,revision,envelope){
   const context=aad(id,revision);
   if(typeof envelope!=="string"||!envelope.length||envelope.length>MAX_ENVELOPE||!/^[A-Za-z0-9+/]+={0,2}$/.test(envelope))throw fail("VAULT_ENVELOPE_INVALID");
   const raw=Buffer.from(envelope,"base64");
   if(raw.toString("base64")!==envelope||raw.length<30||raw.length>MAX_PLAINTEXT+29||raw[0]!==1)throw fail("VAULT_ENVELOPE_INVALID");
   try{
     const cipher=createDecipheriv("aes-256-gcm",enc,raw.subarray(1,13));
     cipher.setAAD(context);cipher.setAuthTag(raw.subarray(13,29));
     return Buffer.concat([cipher.update(raw.subarray(29)),cipher.final()]);
   }catch{throw fail("VAULT_AUTHENTICATION_FAILED");}
 }
 return {slot,seal,open};
}
module.exports={createVaultCrypto,MAX_PLAINTEXT,MAX_ENVELOPE};
