"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createVaultCrypto}=require("../src/utils/sessionVaultCrypto");
const {createSessionVault}=require("../src/utils/sessionVault");
const key="ab".repeat(32);
const namespace="synthetic-session";
const value=Buffer.from("synthetic state, no real credentials");
test("encrypted state round trips with fresh nonce and opaque identifiers",()=>{
 const c=createVaultCrypto(key),id=c.slot(namespace);
 assert.match(id,/^[a-f0-9]{64}$/);
 assert.notEqual(id,c.slot("other"));
 const a=c.seal(id,1,value),b=c.seal(id,1,value);
 assert.notEqual(a,b);
 assert.equal(Buffer.from(a,"base64").includes(value),false);
 assert.deepEqual(c.open(id,1,a),value);
 assert.throws(()=>c.open(id,2,a),{code:"VAULT_AUTHENTICATION_FAILED"});
 assert.throws(()=>c.open(c.slot("other"),1,a),{code:"VAULT_AUTHENTICATION_FAILED"});
 const modified=Buffer.from(a,"base64");modified[modified.length-1]^=1;
 assert.throws(()=>c.open(id,1,modified.toString("base64")),{code:"VAULT_AUTHENTICATION_FAILED"});
 assert.throws(()=>createVaultCrypto("short"),{code:"VAULT_KEY_INVALID"});
});
test("snapshot repository preserves CAS and never transmits raw credentials",async()=>{
 let row=null;
 const fake=async(url,opts)=>{
   const u=new URL(url);
   assert.equal(u.origin,"https://fixture.supabase.co");
   assert.equal(opts.redirect,"error");
   assert.equal(opts.headers.apikey,"sb_secret_"+"x".repeat(32));
   assert.equal(opts.body?.includes(value.toString())||false,false);
   let rows=[];
   if(opts.method==="GET")rows=row?[row]:[];
   if(opts.method==="POST"){
     if(row)return new Response("[]",{status:409});
     row=JSON.parse(opts.body);rows=[{slot:row.slot,revision:row.revision}];
   }
   if(opts.method==="PATCH"&&u.searchParams.get("revision")==="eq."+row.revision){
     row={...row,...JSON.parse(opts.body)};rows=[{slot:row.slot,revision:row.revision}];
   }
   return new Response(JSON.stringify(rows),{status:200});
 };
 const vault=createSessionVault({url:"https://fixture.supabase.co",apiKey:"sb_secret_"+"x".repeat(32),key,fetchImpl:fake});
 assert.equal(await vault.read(namespace),null);
 assert.equal(await vault.write(namespace,value,0),1);
 assert.deepEqual(await vault.read(namespace),{revision:1,bytes:value});
 assert.equal(await vault.write(namespace,Buffer.from("next"),1),2);
 await assert.rejects(vault.write(namespace,value,1),{code:"VAULT_CONFLICT"});
 await assert.rejects(vault.write(namespace,value,0),{code:"VAULT_CONFLICT"});
 assert.equal((await vault.read(namespace)).bytes.toString(),"next");
});
test("rejects invalid API host or public keys",()=>{
 assert.throws(()=>createSessionVault({url:"https://evil.invalid",apiKey:"sb_secret_"+"x".repeat(32),key}),{code:"VAULT_URL_INVALID"});
 assert.throws(()=>createSessionVault({url:"https://fixture.supabase.co",apiKey:"sb_publishable_"+"x".repeat(32),key}),{code:"VAULT_API_KEY_INVALID"});
});
