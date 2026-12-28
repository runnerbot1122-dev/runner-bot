"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const baileys=require("@whiskeysockets/baileys");
const {sdkVersion}=require("../src/utils/aiPollSdkVersion");
const {encodeOfflinePoll,inspectOfflineExtensions}=require("../src/utils/aiPollWireAdapter");
const now=()=>Date.parse("2026-12-07T21:00:00.000Z");
const endDate="2026-12-08T05:00:00.000Z";
const basic={name:"Preferência",values:["Estável","Beta"],selectableCount:1};
const states=[undefined,false,true];
test("1,134 combinations preserve settings and legacy options across every allowed option count",async()=>{
    let cases=0;
    for(let count=2;count<=8;count++){
        const values=Array.from({length:count},(_,i)=>"Opção "+(i+1));
        for(let selectableCount=0;selectableCount<=count;selectableCount++){
            for(const hideVoter of states)for(const canAddOption of states)for(const timestampUnit of [undefined,"seconds","milliseconds"]){
                const p={...basic,values,selectableCount,...(hideVoter===undefined?{}:{hideVoter}),...(canAddOption===undefined?{}:{canAddOption}),...(timestampUnit?{endDate}:{})};
                const r=await encodeOfflinePoll(p,{baileys,now,timestampUnit});
                const expected={...(timestampUnit?{endTime:String(Date.parse(endDate)/(timestampUnit==="seconds"?1000:1))}:{}),...(hideVoter===undefined?{}:{hideParticipantName:hideVoter}),...(canAddOption===undefined?{}:{allowAddOption:canAddOption})};
                assert.deepEqual(inspectOfflineExtensions(r.bytes,r.envelopeTag),expected);
                const decoded=baileys.proto.Message.decode(r.bytes)[r.envelope];
                assert.equal(decoded.name,p.name);
                assert.equal(decoded.selectableOptionsCount,selectableCount);
                assert.deepEqual(decoded.options.map(o=>o.optionName),values);
                assert.equal(r.delivery,"disabled");
                cases++;
            }
        }
    }
    assert.equal(cases,1134);
    console.log("Poll adapter combination cases:",cases);
});
test("boundary cases: multibyte text, maximum labels, canonical dates and expiry limits",async()=>{
    const p={name:"é".repeat(75),values:["😀".repeat(25),"x".repeat(100)],selectableCount:1,hideVoter:false,canAddOption:true};
    const r=await encodeOfflinePoll(p,{baileys,now});
    assert.equal(baileys.proto.Message.decode(r.bytes)[r.envelope].name,p.name);
    for(const duration of [1,7*86400000]){
        const date=new Date(now()+duration).toISOString();
        const v=await encodeOfflinePoll({...basic,endDate:date},{baileys,now,timestampUnit:"milliseconds"});
        assert.equal(inspectOfflineExtensions(v.bytes,v.envelopeTag).endTime,String(now()+duration));
    }
    for(const args of [{...basic,name:"é".repeat(76)},{...basic,values:["😀".repeat(26),"B"]},{...basic,endDate:new Date(now()).toISOString()},{...basic,endDate:new Date(now()+7*86400000+1).toISOString()},{...basic,values:["Ａ","a"]},{...basic,values:Array(2)}]){
        await assert.rejects(encodeOfflinePoll(args,{baileys,now,timestampUnit:"milliseconds"}));
    }
});
test("malformed fields, duplicate envelopes, duplicate extension tags and invalid boolean values fail closed",()=>{
    // Envelope field 49, length-delimited, containing synthetic nested fields.
    const envelope=b=>Buffer.from([0x8a,0x03,b.length,...b]);
    const valid=envelope([0x50,0x01]);
    assert.deepEqual(inspectOfflineExtensions(valid,49),{hideParticipantName:true});
    const invalid=[
        Buffer.alloc(0),Buffer.alloc(65537),Buffer.from([0]),Buffer.from([0x8a,0x03,0xff,0x7f]),
        envelope([0x50,0x02]),envelope([0x50,0x00,0x50,0x01]),envelope([0x52,0x01,0x01]),
        envelope([0x58,0x80]),envelope([0x4b]),Buffer.concat([valid,valid]),envelope([0x48,...Array(10).fill(0xff)]),
        envelope([0x09,0x01]),envelope([0x0d,0x01])
    ];
    for(const bytes of invalid)assert.throws(()=>inspectOfflineExtensions(bytes,49),/invalid_wire/);
    console.log("Malformed poll wire cases rejected:",invalid.length);
});
test("actual transport serializer verifies legacy loss or native preservation by audited SDK version",async()=>{
    const r=await encodeOfflinePoll({...basic,hideVoter:true,canAddOption:false},{baileys,now});
    assert.equal(typeof baileys.encodeWAMessage,"function");
    const decoded=baileys.proto.Message.decode(r.bytes);
    const padded=Buffer.from(baileys.encodeWAMessage(decoded));
    // Baileys pads serialized messages before encryption.
    const padding=padded[padded.length-1];
    assert.ok(padding>=1&&padding<=16&&padded.subarray(-padding).every(x=>x===padding));
    const serialized=padded.subarray(0,-padding);
    assert.deepEqual(inspectOfflineExtensions(serialized,r.envelopeTag),["7.2.1","1.1.1"].includes(sdkVersion(baileys))?{hideParticipantName:true,allowAddOption:false}:{});
    assert.deepEqual(baileys.proto.Message.decode(serialized)[r.envelope].options.map(o=>o.optionName),basic.values);
    console.log("Version-specific serializer contract verified; delivery remains disabled.");
});
