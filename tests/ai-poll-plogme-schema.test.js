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

test("isolated nested codec extension survives actual pre-encryption serializer without changing ordinary polls",{skip:!path},async()=>{
    const {root}=protobuf.parse(fs.readFileSync(path,"utf8"),{keepCase:true});
    const independent=root.lookupType("proto.Message");
    const p={name:"Preferência",values:["Estável","Beta"],selectableCount:1,endDate,hideVoter:true,canAddOption:false};
    const r=await encodeOfflinePoll(p,{baileys,now,timestampUnit:"seconds"});
    const base=baileys.proto.Message.decode(r.bytes);
    const target=base[r.envelope];
    const original=baileys.proto.Message.PollCreationMessage.encode;
    assert.equal(typeof original,"function");
    const nested=baileys.proto.Message.PollCreationMessage;
    const stripPadding=bytes=>{
        const b=Buffer.from(bytes),n=b[b.length-1];
        assert.ok(n>=1&&n<=16&&b.subarray(-n).every(x=>x===n));
        return b.subarray(0,-n);
    };
    // No production patch: one synthetic message object in this test process only.
    let hits=0;
    const extension=new WeakMap([[target,{endTime:Date.parse(endDate)/1000,hideParticipantName:true,allowAddOption:false}]]);
    const ordinary=baileys.proto.Message.decode(r.bytes);
    const baseline=stripPadding(baileys.encodeWAMessage(ordinary));
    try{
        nested.encode=function(message,writer){
            const result=original.call(this,message,writer);
            const ext=extension.get(message);
            if(!ext)return result;
            hits++;
            return result.uint32(72).int64(ext.endTime).uint32(80).bool(ext.hideParticipantName).uint32(88).bool(ext.allowAddOption);
        };
        const payload=stripPadding(baileys.encodeWAMessage(base));
        assert.equal(hits,1);
        const poll=independent.decode(payload)[r.envelope];
        assert.equal(String(poll.endTime),String(Date.parse(endDate)/1000));
        assert.equal(poll.hideParticipantName,true);
        assert.equal(poll.allowAddOption,false);
        assert.ok(Object.hasOwn(poll,"allowAddOption"));
        assert.equal(poll.name,p.name);
        assert.deepEqual(poll.options.map(o=>o.optionName),p.values);
        assert.ok(stripPadding(baileys.encodeWAMessage(ordinary)).equals(baseline));
        assert.equal(hits,1);
        const text=baileys.proto.Message.fromObject({conversation:"ordinary text"});
        assert.equal(independent.decode(stripPadding(baileys.encodeWAMessage(text))).conversation,"ordinary text");
        assert.equal(hits,1);
    }finally{nested.encode=original;}
    assert.equal(nested.encode,original);
    const unpatched=independent.decode(stripPadding(baileys.encodeWAMessage(base)))[r.envelope];
    assert.equal(Object.hasOwn(unpatched,"hideParticipantName"),false);
    console.log("Scoped test-only codec extension survived actual Baileys pre-encryption serializer; live relay not exercised.");
});
