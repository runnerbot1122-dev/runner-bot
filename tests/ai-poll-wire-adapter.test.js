"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const baileys=require("@whiskeysockets/baileys");
const {sdkVersion}=require("../src/utils/aiPollSdkVersion");
const {encodeOfflinePoll,inspectOfflineExtensions}=require("../src/utils/aiPollWireAdapter");
const now=()=>Date.parse("2026-12-07T21:00:00.000Z");
const basic={name:"Preferência",values:["Estável","Beta"],selectableCount:1};
const endDate="2026-12-08T05:00:00.000Z";
test("advanced fields survive actual Baileys base encoding with explicit wire time unit",async()=>{
    for(const selectableCount of [1,2]){
        const p={...basic,selectableCount,endDate,hideVoter:true,canAddOption:false};
        const r=await encodeOfflinePoll(p,{baileys,now,timestampUnit:"seconds"});
        assert.equal(r.delivery,"disabled");
        assert.deepEqual(inspectOfflineExtensions(r.bytes,r.envelopeTag),{endTime:String(Date.parse(endDate)/1000),hideParticipantName:true,allowAddOption:false});
        const original=baileys.proto.Message.decode(r.bytes)[r.envelope];
        assert.equal(original.name,p.name);
        assert.equal(original.selectableOptionsCount,selectableCount);
        assert.deepEqual(original.options.map(o=>o.optionName),p.values);
    }
});
test("omitted fields stay omitted and explicit false survives",async()=>{
    const r=await encodeOfflinePoll({...basic,hideVoter:false,canAddOption:true},{baileys,now});
    assert.deepEqual(inspectOfflineExtensions(r.bytes,r.envelopeTag),{hideParticipantName:false,allowAddOption:true});
    const b=await encodeOfflinePoll(basic,{baileys,now});
    assert.deepEqual(inspectOfflineExtensions(b.bytes,b.envelopeTag),{});
});
test("unknown expiry units and malformed input fail closed",async()=>{
    await assert.rejects(encodeOfflinePoll({...basic,endDate},{baileys,now}),/timestamp_unit_required/);
    await assert.rejects(encodeOfflinePoll({...basic,hideVoter:"true"},{baileys,now}),/invalid_poll/);
    assert.throws(()=>inspectOfflineExtensions(Buffer.from([255]),49),/invalid_wire/);
    assert.throws(()=>inspectOfflineExtensions(Buffer.from([1]),111),/unverified_envelope/);
});
test("version-specific codec round trip verifies legacy loss or native preservation without a live transport claim",async()=>{
    const r=await encodeOfflinePoll({...basic,hideVoter:true,canAddOption:false},{baileys,now});
    const reencoded=baileys.proto.Message.encode(baileys.proto.Message.decode(r.bytes)).finish();
    assert.deepEqual(inspectOfflineExtensions(reencoded,r.envelopeTag),["7.2.1","1.1.1"].includes(sdkVersion(baileys))?{hideParticipantName:true,allowAddOption:false}:{});
    assert.equal(r.delivery,"disabled");
});
