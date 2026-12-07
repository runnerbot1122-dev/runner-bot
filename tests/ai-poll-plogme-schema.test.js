"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const protobuf=require("protobufjs");
const baileys=require("@whiskeysockets/baileys");
const {encodeOfflinePoll}=require("../src/utils/aiPollWireAdapter");
const now=()=>Date.parse("2026-12-07T21:00:00.000Z");
const endDate="2026-12-08T05:00:00.000Z";
const path=process.env.AI_PLOGME_SCHEMA;
test("independent decoder using exact pinned Plogme schema recognizes all extension combinations",{skip:!path},async()=>{
    const source=fs.readFileSync(path,"utf8");
    assert.ok(Buffer.byteLength(source)<8*1024*1024);
    const {root}=protobuf.parse(source,{keepCase:true});
    const codec=root.lookupType("proto.Message");
    const states=[undefined,true,false];
    let count=0;
    for(const selectableCount of [0,1,2])for(const hideVoter of states)for(const canAddOption of states)for(const timestampUnit of [undefined,"seconds","milliseconds"]){
        const p={name:"Preferência",values:["Estável","Beta"],selectableCount,...(hideVoter===undefined?{}:{hideVoter}),...(canAddOption===undefined?{}:{canAddOption}),...(timestampUnit?{endDate}:{})};
        const r=await encodeOfflinePoll(p,{baileys,now,timestampUnit});
        const decoded=codec.decode(r.bytes),poll=decoded[r.envelope];
        assert.equal(poll.name,p.name);
        assert.equal(poll.selectableOptionsCount,selectableCount);
        assert.deepEqual(poll.options.map(o=>o.optionName),p.values);
        for(const [key,value] of [["hideParticipantName",hideVoter],["allowAddOption",canAddOption]]){
            assert.equal(Object.hasOwn(poll,key),value!==undefined);
            if(value!==undefined)assert.equal(poll[key],value);
        }
        assert.equal(Object.hasOwn(poll,"endTime"),Boolean(timestampUnit));
        if(timestampUnit)assert.equal(String(poll.endTime),String(Date.parse(endDate)/(timestampUnit==="seconds"?1000:1)));
        const second=codec.decode(codec.encode(decoded).finish())[r.envelope];
        assert.deepEqual(codec.toObject({[r.envelope]:second},{longs:String}),codec.toObject({[r.envelope]:poll},{longs:String}));
        count++;
    }
    assert.equal(count,81);
    console.log("Exact Plogme schema independent interoperability cases:",count);
});
