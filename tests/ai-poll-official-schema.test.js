"use strict";
// Independent pinned official decoder; no network, socket or session in test.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {createHash}=require("node:crypto");
const protobuf=require("protobufjs");
const {selectedPackage,sdkVersion}=require("../src/utils/aiPollSdkVersion");
const {encodeOfflinePoll}=require("../src/utils/aiPollWireAdapter");
const path=process.env.AI_OFFICIAL_BAILEYS_SCHEMA;
const now=()=>Date.parse("2026-12-07T21:00:00.000Z");
const endDate="2026-12-08T05:00:00.000Z";
test("independent official poll schema verifies native codec and pre-encryption serializer in 81 cases",{skip:!path},async()=>{
 const bytes=fs.readFileSync(path);
 assert.ok(bytes.length<2*1024*1024);
 const hash=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
 assert.equal(hash,"3cac64890ae71ed98af8897629de39dff447be51");
 const root=protobuf.parse(bytes.toString("utf8"),{keepCase:true}).root;
 const codec=root.lookupType("proto.Message"),pollType=root.lookupType("proto.Message.PollCreationMessage");
 for(const [field,id,type] of [["endTime",9,"int64"],["hideParticipantName",10,"bool"],["allowAddOption",11,"bool"]]){
  assert.equal(pollType.fields[field].id,id);assert.equal(pollType.fields[field].type,type);
 }
 const sdk=require(selectedPackage());
 assert.ok(["7.2.1","1.1.1"].includes(sdkVersion(sdk)));
 const states=[undefined,true,false];
 let count=0;
 for(const selectableCount of [0,1,2])for(const hideVoter of states)for(const canAddOption of states)for(const timestampUnit of [undefined,"seconds","milliseconds"]){
  const p={name:"Preferência",values:["Estável","Beta"],selectableCount,...(hideVoter===undefined?{}:{hideVoter}),...(canAddOption===undefined?{}:{canAddOption}),...(timestampUnit?{endDate}:{})};
  const r=await encodeOfflinePoll(p,{baileys:sdk,now,timestampUnit});
  const verify=raw=>{
   const decoded=codec.decode(raw),poll=decoded[r.envelope];
   assert.ok(poll);
   assert.equal(poll.name,p.name);assert.equal(poll.selectableOptionsCount,selectableCount);
   assert.deepEqual(poll.options.map(o=>o.optionName),p.values);
   for(const [key,value] of [["hideParticipantName",hideVoter],["allowAddOption",canAddOption]]){
    assert.equal(Object.hasOwn(poll,key),value!==undefined);
    if(value!==undefined)assert.equal(poll[key],value);
   }
   assert.equal(Object.hasOwn(poll,"endTime"),Boolean(timestampUnit));
   if(timestampUnit)assert.equal(String(poll.endTime),String(Date.parse(endDate)/(timestampUnit==="seconds"?1000:1)));
  };
  verify(r.bytes);
  const serialized=Buffer.from(sdk.encodeWAMessage(sdk.proto.Message.decode(r.bytes)));
  const pad=serialized.at(-1);
  assert.ok(pad>=1&&pad<=16&&serialized.subarray(-pad).every(x=>x===pad));
  verify(serialized.subarray(0,-pad));
  assert.equal(r.delivery,"disabled");
  count++;
 }
 assert.equal(count,81);
 console.log("Pinned official schema: 81 poll codec and serializer cases; client delivery not tested.");
});
