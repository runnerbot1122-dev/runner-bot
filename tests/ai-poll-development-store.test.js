"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const baileys=require("@whiskeysockets/baileys");
const {installCandidateCodec,prepareOfflineCandidatePoll}=require("../src/utils/aiPollCodecCandidate");
const {createDevelopmentPollStore}=require("../src/utils/aiPollDevelopmentStore");
const sessionId="poll-test",chat="22222222222@s.whatsapp.net";
const start=Date.parse("2026-12-07T21:00:00.000Z");
const key={remoteJid:chat,fromMe:true,id:"TEST-01"};
const args={name:"Preferência",values:["Estável","Beta"],selectableCount:1,endDate:new Date(start+60000).toISOString(),hideVoter:false,canAddOption:true};
test("scoped store preserves bytes, explicit false, secret and fresh decoded copies",async()=>{
    let clock=start;
    const now=()=>clock,restore=installCandidateCodec(baileys,{offline:true});
    const codec=baileys.proto.Message;
    try{
        const store=createDevelopmentPollStore({offline:true,baileys,sessionId,chat,now});
        const r=await prepareOfflineCandidatePoll(args,{baileys,now});
        const original=Buffer.from(r.bytes);
        store.save(key,sessionId,r.bytes);
        store.save(key,sessionId,r.bytes);
        assert.equal(store.size(),1);
        r.bytes.fill(0);
        const m=await store.getMessage(key,sessionId);
        assert.deepEqual(Buffer.from(codec.encode(m).finish()),original);
        assert.equal(m.pollCreationMessageV3.hideParticipantName,false);
        assert.equal(m.pollCreationMessageV3.allowAddOption,true);
        assert.equal(m.pollCreationMessageV3.endTime,start+60000);
        assert.equal(m.messageContextInfo.messageSecret.length,32);
        m.pollCreationMessageV3.name="modified";
        assert.deepEqual(Buffer.from(codec.encode(await store.getMessage(key,sessionId)).finish()),original);
        for(const [k,s] of [[key,"other"],[{...key,remoteJid:"33333333333@s.whatsapp.net"},sessionId],[{...key,fromMe:false},sessionId],[{...key,id:"absent"},sessionId]]){
            assert.equal(await store.getMessage(k,s),undefined);
            if(k.id!=="absent")assert.throws(()=>store.save(k,s,original),/forbidden/);
        }
        clock+=60000;
        assert.equal(await store.getMessage(key,sessionId),undefined);
        assert.equal(store.size(),0);
        assert.throws(()=>store.save(key,sessionId,original),/expired/);
    }finally{restore();}
});
test("store fails closed on collisions, capacity, unsupported content and missing codec extension",async()=>{
    const now=()=>start,restore=installCandidateCodec(baileys,{offline:true});
    const codec=baileys.proto.Message;
    const store=createDevelopmentPollStore({offline:true,baileys,sessionId,chat,now,maxEntries:1});
    try{
        assert.throws(()=>createDevelopmentPollStore({baileys,sessionId,chat}),/offline_only/);
        const first=await prepareOfflineCandidatePoll(args,{baileys,now});
        const next=await prepareOfflineCandidatePoll({...args,name:"Outra"}, {baileys,now});
        store.save(key,sessionId,first.bytes);
        assert.throws(()=>store.save(key,sessionId,next.bytes),/message_id_collision/);
        assert.throws(()=>store.save({...key,id:"TEST-02"},sessionId,next.bytes),/store_full/);
        const noSecret=codec.fromObject(first.message);
        delete noSecret.messageContextInfo;
        assert.throws(()=>store.save(key,sessionId,Buffer.from(codec.encode(noSecret).finish())),/missing_poll_secret/);
        const ordinary=await prepareOfflineCandidatePoll({name:"Normal",values:["A","B"],selectableCount:1},{baileys,now});
        assert.throws(()=>store.save(key,sessionId,ordinary.bytes),/not_advanced_poll/);
        restore();
        await assert.rejects(store.getMessage(key,sessionId),/extension_lost/);
    }finally{restore();store.clear();}
    assert.equal(store.size(),0);
});
test("store TTL expires even when a poll has no end date",async()=>{
    let clock=start;
    const now=()=>clock,restore=installCandidateCodec(baileys,{offline:true});
    try{
        const store=createDevelopmentPollStore({offline:true,baileys,sessionId,chat,now,ttlMs:1000});
        const r=await prepareOfflineCandidatePoll({name:"Normal",values:["A","B"],selectableCount:1,hideVoter:true},{baileys,now});
        store.save(key,sessionId,r.bytes);
        clock+=999;
        assert.ok(await store.getMessage(key,sessionId));
        clock++;
        assert.equal(await store.getMessage(key,sessionId),undefined);
    }finally{restore();}
});
