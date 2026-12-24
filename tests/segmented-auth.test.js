"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {openSegmentedAuth}=require("../src/core/vaultAuthSegmented");
const baileys={
 BufferJSON:{replacer:(k,v)=>v,reviver:(k,v)=>v?.type==="Buffer"?Buffer.from(v.data):v},
 proto:{Message:{AppStateSyncKeyData:{fromObject:v=>({...v,converted:true})}}}
};
function fixture({missing=false}={}){
 const rows=new Map();
 if(!missing)rows.set("creds",{revision:1,bytes:Buffer.from('{"registered":true,"me":{"id":"synthetic"}}')});
 let writes=0,reads=0,fail=false;
 const vault={
  async readItems(namespace,keys){
    assert.equal(namespace,"synthetic");
    reads++;
    return new Map(keys.filter(k=>rows.has(k)).map(k=>[k,{revision:rows.get(k).revision,bytes:Buffer.from(rows.get(k).bytes)}]));
  },
  async writeItems(namespace,changes){
    assert.equal(namespace,"synthetic");
    if(fail)throw Object.assign(Error("conflict"),{code:"VAULT_CONFLICT"});
    if(changes.length>128)throw Error("oversized batch");
    for(const change of changes){
      if((rows.get(change.key)?.revision??0)!==change.expectedRevision)throw Object.assign(Error("conflict"),{code:"VAULT_CONFLICT"});
    }
    const out=new Map();
    for(const change of changes){
      const revision=change.expectedRevision+1;
      rows.set(change.key,{revision,bytes:Buffer.from(change.bytes)});
      out.set(change.key,revision);
    }
    writes++;return out;
  }
 };
 return {rows,vault,get reads(){return reads;},get writes(){return writes;},fail(){fail=true;},open:onFailure=>openSegmentedAuth({vault,namespace:"synthetic",baileys,onFailure})};
}
test("missing credentials fail closed without generating another account",async()=>{
 const f=fixture({missing:true});
 await assert.rejects(f.open(),{code:"AUTH_STATE_MISSING"});
 assert.equal(f.writes,0);
});
test("updates change only touched encrypted records and preserve Buffer keys",async()=>{
 const f=fixture(),a=await f.open();
 await a.state.keys.set({"session":{"one":Buffer.from([1,2,3]),"two":Buffer.from([4,5,6])}});
 assert.equal(f.rows.size,3);
 assert.equal(f.rows.get("creds").revision,1);
 const before=f.rows.get("key:7:session:one").bytes;
 await a.state.keys.set({"session":{"two":Buffer.from([8,9])}});
 assert.deepEqual(f.rows.get("key:7:session:one").bytes,before);
 assert.deepEqual((await a.state.keys.get("session",["one"])).one,Buffer.from([1,2,3]));
 a.state.creds.me.id="updated";
 await a.saveCreds();
 assert.equal(f.rows.get("creds").revision,2);
 await a.close();
 const b=await f.open();
 assert.equal(b.state.creds.me.id,"updated");
 assert.deepEqual((await b.state.keys.get("session",["two"])).two,Buffer.from([8,9]));
 await b.state.keys.set({"session":{"two":undefined}});
 await b.close();
 const c=await f.open();
 assert.equal((await c.state.keys.get("session",["two"])).two,undefined);
 assert.equal(f.rows.get("key:7:session:two").revision,3);
 await c.close();
});
test("app-state keys revive with Baileys proto converter",async()=>{
 const f=fixture(),a=await f.open();
 await a.state.keys.set({"app-state-sync-key":{"version":{keyData:Buffer.from([11])}}});
 const result=await a.state.keys.get("app-state-sync-key",["version"]);
 assert.deepEqual(result.version,{keyData:Buffer.from([11]),converted:true});
 await a.close();
});
test("concurrent writes serialize; stale revisions fail closed and signal once",async()=>{
 const f=fixture(),a=await f.open();
 const data={"pre-key":{"1":Buffer.from([1])}};
 const first=a.state.keys.set(data);
 data["pre-key"]["1"][0]=9;
 const second=a.state.keys.set({"pre-key":{"2":Buffer.from([2])}});
 await Promise.all([first,second]);
 assert.deepEqual((await a.state.keys.get("pre-key",["1","2"]))["1"],Buffer.from([1]));
 let count=0;
 f.fail();
 await assert.rejects(a.state.keys.set({"pre-key":{"3":Buffer.from([3])}}),{code:"VAULT_CONFLICT"});
 await assert.rejects(a.saveCreds(),{code:"VAULT_CONFLICT"});
 await assert.rejects(a.state.keys.get("pre-key",["1"]),{code:"VAULT_CONFLICT"});
 await assert.rejects(a.close(),{code:"VAULT_CONFLICT"});
});
test("synthetic sessions of 10, 25 and 50 MiB do not require monolithic state writes",async()=>{
 for(const sizeMiB of [10,25,50]){
   const f=fixture(),a=await f.open();
   const segment="S".repeat(1024*1024);
   for(let i=0;i<sizeMiB;i+=4){
     const keys=Object.create(null);
     for(let j=i;j<Math.min(i+4,sizeMiB);j++)keys[String(j)]=segment;
     await a.state.keys.set({session:keys});
   }
   assert.equal(f.rows.size,sizeMiB+1);
   assert.equal(f.rows.get("creds").revision,1);
   await a.close();
   const b=await f.open();
   assert.equal((await b.state.keys.get("session",["0",String(sizeMiB-1)]))["0"].length,1024*1024);
   await b.close();
 }
});

test("reads and writes share one serialized queue",async()=>{
 const f=fixture(),a=await f.open();
 const first=a.state.keys.set({session:{one:"first"}});
 const read=a.state.keys.get("session",["one"]);
 const second=a.state.keys.set({session:{one:"second"}});
 await first;
 assert.equal((await read).one,"first");
 await second;
 assert.equal((await a.state.keys.get("session",["one"])).one,"second");
 await a.close();
});

test("explicit fresh initialization persists once and never overwrites existing state",async()=>{
 const f=fixture({missing:true});
 let created=0;
 const codec={...baileys,initAuthCreds(){created++;return {registered:false,synthetic:true};}};
 const options={vault:f.vault,namespace:"synthetic",baileys:codec,allowCreate:true};
 const a=await openSegmentedAuth(options);
 assert.equal(a.state.creds.registered,false);
 assert.equal(f.writes,1);
 await a.close();
 const b=await openSegmentedAuth(options);
 assert.equal(b.state.creds.synthetic,true);
 assert.equal(created,1);
 assert.equal(f.writes,1);
 await b.close();
});
test("fresh initialization fails on persistence conflict",async()=>{
 const f=fixture({missing:true});
 f.fail();
 await assert.rejects(openSegmentedAuth({vault:f.vault,namespace:"synthetic",baileys:{...baileys,initAuthCreds:()=>({registered:false})},allowCreate:true}),{code:"VAULT_CONFLICT"});
 assert.equal(f.rows.size,0);
});
