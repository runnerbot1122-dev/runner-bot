"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const baileys=require("@whiskeysockets/baileys");
const {installCandidateCodec,prepareOfflineCandidatePoll}=require("../src/utils/aiPollCodecCandidate");
const {encodeOfflinePoll}=require("../src/utils/aiPollWireAdapter");
const now=()=>Date.parse("2026-12-07T21:00:00.000Z");
const p={name:"Preferência",values:["Estável","Beta"],selectableCount:1};
test("candidate is explicitly offline only and rejects a foreign codec before mutation",()=>{
    const c=baileys.proto.Message.PollCreationMessage;
    const original=c.encode;
    assert.throws(()=>installCandidateCodec(baileys),/offline_only/);
    assert.throws(()=>installCandidateCodec({proto:{Message:{PollCreationMessage:c}}},{offline:true}),/codec_version_unverified/);
    assert.equal(c.encode,original);
});
test("candidate preserves absence and all explicit boolean combinations across repeated reconstruction",async()=>{
    const states=[undefined,false,true],samples=[];
    for(const hideVoter of states)for(const canAddOption of states){
        const args={...p,...(hideVoter===undefined?{}:{hideVoter}),...(canAddOption===undefined?{}:{canAddOption})};
        samples.push({r:await encodeOfflinePoll(args,{baileys,now}),hideVoter,canAddOption});
    }
    const message=baileys.proto.Message;
    const codec=message.PollCreationMessage;
    const originals=Object.fromEntries(["encode","decode","fromObject","toObject"].map(k=>[k,codec[k]]));
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        for(const {r,hideVoter,canAddOption} of samples){
            let m=message.decode(r.bytes);
            for(let i=0;i<5;i++){
                const poll=m[r.envelope];
                for(const [key,value] of [["hideParticipantName",hideVoter],["allowAddOption",canAddOption]]){
                    assert.equal(Object.hasOwn(poll,key),value!==undefined);
                    if(value!==undefined)assert.equal(poll[key],value);
                }
                assert.deepEqual(Buffer.from(message.encode(m).finish()),r.bytes);
                m=message.fromObject(JSON.parse(JSON.stringify(message.toObject(m,{longs:String,bytes:String}))));
            }
        }
    }finally{restore();}
    for(const [k,v] of Object.entries(originals))assert.equal(codec[k],v);
    console.log("Candidate reconstruction matrix: 45 iterations");
});
test("candidate refuses invalid extension wire types and repeated fields",()=>{
    const c=baileys.proto.Message.PollCreationMessage;
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        for(const bytes of [[0x50,2],[0x50,1,0x50,0],[0x52,1,1],[0x48,0],[0x58,0x80]]){
            assert.throws(()=>c.decode(Buffer.from(bytes)),/invalid_(wire|extension)/);
        }
        const plain=c.decode(Buffer.from([0x12,1,0x41]));
        assert.equal(plain.name,"A");
        assert.equal(Object.hasOwn(plain,"hideParticipantName"),false);
    }finally{restore();}
});

test("builder maps 54 advanced combinations to the audited normal/V3 millisecond representation",async()=>{
    const {inspectOfflineExtensions}=require("../src/utils/aiPollWireAdapter");
    const endDate="2026-12-08T05:00:00.123Z";
    await assert.rejects(prepareOfflineCandidatePoll(p,{baileys,now}),/candidate_not_installed/);
    const restore=installCandidateCodec(baileys,{offline:true});
    let count=0;
    try{
        for(const selectableCount of [0,1,2])for(const hideVoter of [undefined,false,true])for(const canAddOption of [undefined,false,true])for(const expiry of [undefined,endDate]){
            const args={...p,selectableCount,...(hideVoter===undefined?{}:{hideVoter}),...(canAddOption===undefined?{}:{canAddOption}),...(expiry?{endDate:expiry}:{})};
            const r=await prepareOfflineCandidatePoll(args,{baileys,now});
            const expected={...(expiry?{endTime:String(Date.parse(expiry))}:{}),...(hideVoter===undefined?{}:{hideParticipantName:hideVoter}),...(canAddOption===undefined?{}:{allowAddOption:canAddOption})};
            assert.deepEqual(inspectOfflineExtensions(r.bytes,r.envelopeTag),expected);
            assert.equal(r.envelope,selectableCount===1?"pollCreationMessageV3":"pollCreationMessage");
            assert.equal(r.timestampUnit,expiry?"milliseconds":null);
            assert.equal(r.delivery,"disabled");
            count++;
        }
    }finally{restore();}
    assert.equal(count,54);
    console.log("Audited millisecond builder combinations:",count);
});

test("native synthetic basic poll retains absence without treating optional nullish fields as real expiry",async()=>{
    const {sdkVersion}=require("../src/utils/aiPollSdkVersion");
    const {normalizeOfflineBase}=require("../src/utils/aiPollWireAdapter");
    const restore=installCandidateCodec(baileys,{offline:true});
    try{
        const raw=await baileys.generateWAMessageContent({poll:{name:"Fixture",values:["A","B"],selectableCount:1}},{});
        const key=Object.keys(raw).find(k=>/^pollCreationMessage(?:V\d+)?$/.test(k));
        const input=sdkVersion(baileys)==="1.1.1"?{...raw,[key]:{...raw[key],endTime:undefined,hideParticipantName:false,allowAddOption:false}}:raw;
        const base=normalizeOfflineBase(baileys,input);
        assert.equal(Object.hasOwn(base[key],"endTime"),false);
        assert.equal(Object.hasOwn(base[key],"hideParticipantName"),false);
        assert.equal(Object.hasOwn(base[key],"allowAddOption"),false);
        assert.deepEqual(Buffer.from(base.messageContextInfo.messageSecret),Buffer.from(raw.messageContextInfo.messageSecret));
        await assert.rejects(prepareOfflineCandidatePoll({...p,endDate:null},{baileys,now}),/invalid_poll_expiry/);
    }finally{restore();}
});
