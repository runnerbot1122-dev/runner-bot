"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createSessionVault}=require("../src/utils/sessionVault");
const key="ab".repeat(32),namespace="synthetic-session";
function fixture(){
 const rows=new Map();
 let holder=null;
 let rejectNext=false;
 const fake=async(url,options)=>{
   const target=new URL(url),path=target.pathname;
   const body=options.body?JSON.parse(options.body):undefined;
   if(path.endsWith("/runner_lease_claim")){
     if(holder!==null)return Response.json(false);
     holder=body.p_holder;return Response.json(true);
   }
   if(path.endsWith("/runner_lease_renew"))return Response.json(holder===body.p_holder);
   if(path.endsWith("/runner_lease_release")){
     const success=holder===body.p_holder;
     if(success)holder=null;
     return Response.json(success);
   }
   if(path.endsWith("/runner_vault_item_batch")){
     assert.equal(body.p_holder,holder);
     assert.equal(body.p_slot,createSessionVaultCryptoSlot());
     if(rejectNext){
       rejectNext=false;
       return Response.json({message:"conflict"},{status:409});
     }
     for(const item of body.p_items){
       assert.match(item.item,/^[0-9a-f]{64}$/);
       assert.equal(options.body.includes("synthetic-secret"),false);
       if((rows.get(item.item)?.revision??0)!==item.expected)return Response.json({message:"conflict"},{status:409});
     }
     const result=[];
     for(const item of body.p_items){
       const revision=item.expected+1;
       rows.set(item.item,{slot:body.p_slot,item:item.item,envelope:item.envelope,revision});
       result.push({item:item.item,revision});
     }
     return Response.json(result);
   }
   if(path.endsWith("/runner_session_items")&&options.method==="GET"){
     const requested=target.searchParams.get("item")?.replace(/^in\.\(/,"").replace(/\)$/,"").split(",")??[];
     return Response.json(requested.map(id=>rows.get(id)).filter(Boolean));
   }
   throw Error("Unexpected route "+path);
 };
 const vault=createSessionVault({url:"https://fixture.supabase.co",apiKey:"sb_secret_"+"x".repeat(32),key,fetchImpl:fake});
 function createSessionVaultCryptoSlot(){return require("../src/utils/sessionVaultCrypto").createVaultCrypto(key).slot(namespace);}
 return {vault,rows,rejectNext:()=>{rejectNext=true;}};
}
test("segment transport encrypts each item independently, verifies identity and round trips",async()=>{
 const f=fixture();
 const leased=await f.vault.acquire(namespace);
 const entries=[
   {key:"creds",expectedRevision:0,bytes:Buffer.from('{"registered":true,"data":"synthetic-secret"}')},
   {key:"key:7:session:one",expectedRevision:0,bytes:Buffer.from("synthetic-secret-key")}
 ];
 const revisions=await leased.writeItems(namespace,entries);
 assert.deepEqual([...revisions.values()],[1,1]);
 assert.equal(f.rows.size,2);
 for(const row of f.rows.values()){
   assert.equal(row.envelope.includes("synthetic-secret"),false);
   assert.match(row.item,/^[a-f0-9]{64}$/);
 }
 const saved=await leased.readItems(namespace,entries.map(x=>x.key));
 for(const entry of entries)assert.deepEqual(saved.get(entry.key).bytes,entry.bytes);
 assert.equal((await leased.readItems(namespace,["not-present"])).size,0);
 const again=await leased.writeItems(namespace,[{key:"creds",expectedRevision:1,bytes:Buffer.from("changed")}]);
 assert.equal(again.get("creds"),2);
 await leased.release();
});
test("atomic batch conflicts prevent all writes and fail the exclusive lease",async()=>{
 const f=fixture();
 const leased=await f.vault.acquire(namespace);
 await leased.writeItems(namespace,[{key:"first",expectedRevision:0,bytes:Buffer.from("old")}]);
 f.rejectNext();
 await assert.rejects(leased.writeItems(namespace,[
  {key:"first",expectedRevision:1,bytes:Buffer.from("changed")},
  {key:"second",expectedRevision:0,bytes:Buffer.from("new")}
 ]),{code:"VAULT_CONFLICT"});
 assert.equal(f.rows.size,1);
 await assert.rejects(leased.readItems(namespace,["first"]),{code:"VAULT_LEASE_LOST"});
 await leased.release();
});
test("segment API rejects duplicate entries and oversized individual values",async()=>{
 const f=fixture();
 const leased=await f.vault.acquire(namespace);
 await assert.rejects(leased.writeItems(namespace,[{key:"a",expectedRevision:0,bytes:Buffer.from("ok")},{key:"a",expectedRevision:0,bytes:Buffer.from("ok")}]),{code:"VAULT_BATCH_INVALID"});
 await assert.rejects(leased.writeItems(namespace,[{key:"huge",expectedRevision:0,bytes:Buffer.alloc(4*1024*1024)}]),{code:"VAULT_SIZE"});
 await leased.release();
});
