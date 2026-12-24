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

test("actual relayMessage preserves scoped extension through direct, own-device and group serialization",{skip:!path},async()=>{
    const {createOfflineRelay}=require("./fixtures/ai-poll-relay-fixture");
    const {root}=protobuf.parse(fs.readFileSync(path,"utf8"),{keepCase:true});
    const independent=root.lookupType("proto.Message");
    const fixture=await createOfflineRelay(baileys);
    const nested=baileys.proto.Message.PollCreationMessage;
    const original=nested.encode;
    const extension=new WeakMap();
    const p={name:"Preferência",values:["Estável","Beta"],selectableCount:1,endDate,hideVoter:true,canAddOption:false};
    const wanted={endTime:Date.parse(endDate)/1000,hideParticipantName:true,allowAddOption:false};
    function decode(data){
        const pad=data[data.length-1];
        assert.ok(pad>=1&&pad<=16&&data.subarray(-pad).every(x=>x===pad));
        return independent.decode(data.subarray(0,-pad));
    }
    function pollFrom(message){
        const m=message.deviceSentMessage?.message||message;
        return m.pollCreationMessage||m.pollCreationMessageV3;
    }
    function verifyCaptured(packets){
        let count=0,own=0;
        for(const packet of packets){
            const message=decode(packet.data),poll=pollFrom(message);
            if(!poll)continue;
            count++;
            if(message.deviceSentMessage)own++;
            assert.equal(poll.name,p.name);
            assert.deepEqual(poll.options.map(o=>o.optionName),p.values);
            assert.equal(poll.selectableOptionsCount,p.selectableCount);
            assert.equal(String(poll.endTime),String(wanted.endTime));
            assert.equal(poll.hideParticipantName,true);
            assert.equal(poll.allowAddOption,false);
            assert.ok(Object.hasOwn(poll,"allowAddOption"));
        }
        return {count,own};
    }
    try{
        nested.encode=function(message,writer){
            const out=original.call(this,message,writer),ext=extension.get(message);
            return ext?out.uint32(72).int64(ext.endTime).uint32(80).bool(ext.hideParticipantName).uint32(88).bool(ext.allowAddOption):out;
        };
        for(const [jid,kind] of [[fixture.recipient,"direct"],[fixture.group,"group"]]){
            const r=await encodeOfflinePoll(p,{baileys,now,timestampUnit:"seconds"});
            const m=baileys.generateWAMessageFromContent(jid,baileys.proto.Message.decode(r.bytes),{userJid:fixture.me,messageId:"fixture-"+kind});
            const target=m.message[r.envelope];
            // Bind after message construction, which clones the nested object.
            extension.set(target,wanted);
            const before=fixture.encrypted.length;
            assert.equal(await fixture.sock.relayMessage(jid,m.message,{messageId:m.key.id}),m.key.id);
            const packets=fixture.encrypted.slice(before),verified=verifyCaptured(packets);
            assert.ok(verified.count>0);
            if(kind==="direct"){
                assert.ok(verified.own>0);
                assert.ok(verified.count>verified.own);
            }else assert.equal(verified.count,1);
            assert.equal(fixture.stanzas.at(-1).attrs.to,jid);
            extension.delete(target);
        }
        const ordinary=await baileys.generateWAMessageContent({poll:{name:"Normal",values:["A","B"],selectableCount:1}},{});
        const before=fixture.encrypted.length;
        await fixture.sock.relayMessage(fixture.recipient,ordinary,{messageId:"ordinary-poll"});
        for(const packet of fixture.encrypted.slice(before)){
            const poll=pollFrom(decode(packet.data));
            assert.ok(poll);
            for(const k of ["endTime","hideParticipantName","allowAddOption"])assert.equal(Object.hasOwn(poll,k),false);
        }
        const text=baileys.proto.Message.fromObject({conversation:"ordinary"});
        const mark=fixture.encrypted.length;
        await fixture.sock.relayMessage(fixture.recipient,text,{messageId:"ordinary-text"});
        for(const packet of fixture.encrypted.slice(mark)){
            const message=decode(packet.data);
            assert.equal((message.deviceSentMessage?.message||message).conversation,"ordinary");
        }
    }finally{nested.encode=original;}
    assert.equal(nested.encode,original);
    console.log("Actual Baileys relayMessage exercised with synthetic network/Signal boundary: private, companion, group, ordinary poll and text.");
});

test("transport identity experiment exposes reconstruction and deep-clone limits",{skip:!path},async()=>{
    const {createOfflineRelay}=require("./fixtures/ai-poll-relay-fixture");
    const {root}=protobuf.parse(fs.readFileSync(path,"utf8"),{keepCase:true});
    const independent=root.lookupType("proto.Message");
    const fixture=await createOfflineRelay(baileys,{patchMessageBeforeSending:async m=>structuredClone(m)});
    const nested=baileys.proto.Message.PollCreationMessage,original=nested.encode;
    const p={name:"Preferência",values:["Estável","Beta"],selectableCount:1,hideVoter:true,canAddOption:false};
    const r=await encodeOfflinePoll(p,{baileys,now});
    const base=baileys.generateWAMessageFromContent(fixture.recipient,baileys.proto.Message.decode(r.bytes),{userJid:fixture.me,messageId:"clone-fixture"});
    const target=base.message[r.envelope];
    const extension=new WeakMap([[target,true]]);
    let hits=0;
    try{
        nested.encode=function(message,writer){
            const out=original.call(this,message,writer);
            if(!extension.has(message))return out;
            hits++;
            return out.uint32(80).bool(true).uint32(88).bool(false);
        };
        const reconstructed=baileys.proto.WebMessageInfo.decode(baileys.proto.WebMessageInfo.encode(base).finish());
        assert.notEqual(reconstructed.message[r.envelope],target);
        assert.equal(hits,1);
        const plain=Buffer.from(baileys.encodeWAMessage(reconstructed.message));
        const bytes=plain.subarray(0,-plain.at(-1));
        const restored=independent.decode(bytes)[r.envelope];
        assert.equal(Object.hasOwn(restored,"hideParticipantName"),false);
        assert.equal(Object.hasOwn(restored,"allowAddOption"),false);
        await fixture.sock.relayMessage(fixture.recipient,base.message,{messageId:base.key.id});
        for(const packet of fixture.encrypted){
            const data=packet.data;
            const message=independent.decode(data.subarray(0,-data.at(-1)));
            const inner=message.deviceSentMessage?.message||message;
            assert.equal(Object.hasOwn(inner[r.envelope],"hideParticipantName"),false);
            assert.equal(Object.hasOwn(inner[r.envelope],"allowAddOption"),false);
        }
        assert.equal(hits,1);
        assert.ok(fixture.encrypted.length>0);
    }finally{nested.encode=original;}
    console.log("Identity-only encoder is not safe for deep-clone hooks or stored-message reconstruction; live delivery remains blocked.");
});

test("reversible codec extension retains advanced poll fields across cloning, storage and real relay",{skip:!path},async()=>{
    const {installTestCodec}=require("./fixtures/ai-poll-codec-compatibility");
    const {createOfflineRelay}=require("./fixtures/ai-poll-relay-fixture");
    const {root}=protobuf.parse(fs.readFileSync(path,"utf8"),{keepCase:true});
    const independent=root.lookupType("proto.Message");
    const fixture=await createOfflineRelay(baileys,{patchMessageBeforeSending:async m=>structuredClone(m)});
    const p={name:"Preferência",values:["Estável","Beta"],selectableCount:1,endDate,hideVoter:true,canAddOption:false};
    const expected={endTime:Date.parse(endDate)/1000,hideParticipantName:true,allowAddOption:false};
    const r=await encodeOfflinePoll(p,{baileys,now,timestampUnit:"seconds"});
    const ordinary=await baileys.generateWAMessageContent({poll:{name:"Normal",values:["A","B"],selectableCount:1}},{});
    const baseline=Buffer.from(baileys.proto.Message.encode(ordinary).finish());
    const codec=baileys.proto.Message.PollCreationMessage;
    const original=codec.encode;
    const restore=installTestCodec(baileys);
    try{
        assert.throws(()=>installTestCodec(baileys),/codec_unavailable/);
        const decoded=baileys.proto.Message.decode(r.bytes);
        const verify=poll=>{
            for(const key of Object.keys(expected)){
                assert.ok(Object.hasOwn(poll,key));
                assert.equal(poll[key],expected[key]);
            }
            assert.equal(poll.name,p.name);
            assert.deepEqual(poll.options.map(o=>o.optionName),p.values);
        };
        verify(decoded[r.envelope]);
        assert.deepEqual(Buffer.from(baileys.proto.Message.encode(decoded).finish()),r.bytes);
        const m=baileys.generateWAMessageFromContent(fixture.recipient,decoded,{userJid:fixture.me,messageId:"persistent-test"});
        verify(m.message[r.envelope]);
        const stored=baileys.proto.WebMessageInfo.encode(m).finish();
        const reconstructed=baileys.proto.WebMessageInfo.decode(stored);
        verify(reconstructed.message[r.envelope]);
        const json=baileys.proto.WebMessageInfo.toObject(reconstructed,{longs:String,bytes:String});
        const restored=baileys.proto.WebMessageInfo.fromObject(JSON.parse(JSON.stringify(json)));
        verify(restored.message[r.envelope]);
        for(const jid of [fixture.recipient,fixture.group]){
            const start=fixture.encrypted.length;
            await fixture.sock.relayMessage(jid,restored.message,{messageId:"persistent-"+start});
            let count=0;
            for(const packet of fixture.encrypted.slice(start)){
                const data=packet.data,pad=data.at(-1);
                assert.ok(pad>=1&&pad<=16&&data.subarray(-pad).every(x=>x===pad));
                const outer=independent.decode(data.subarray(0,-pad));
                const inner=outer.deviceSentMessage?.message||outer;
                const poll=inner[r.envelope];
                if(!poll)continue;
                count++;
                assert.equal(String(poll.endTime),String(expected.endTime));
                assert.equal(poll.hideParticipantName,true);
                assert.equal(poll.allowAddOption,false);
                assert.ok(Object.hasOwn(poll,"allowAddOption"));
                assert.deepEqual(poll.options.map(o=>o.optionName),p.values);
            }
            assert.ok(count>0);
        }
        assert.ok(Buffer.from(baileys.proto.Message.encode(ordinary).finish()).equals(baseline));
        assert.ok(Buffer.from(baileys.proto.Message.encode(baileys.proto.Message.decode(baseline)).finish()).equals(baseline));
        for(const invalid of [{hideParticipantName:"false"},{allowAddOption:0},{endTime:NaN},{endTime:0},{endTime:"9007199254740992"}]){
            assert.throws(()=>codec.fromObject({...decoded[r.envelope],...invalid}),/invalid_extension/);
        }
    }finally{restore();}
    restore();
    assert.equal(codec.encode,original);
    assert.equal(Object.hasOwn(baileys.proto.Message.decode(r.bytes)[r.envelope],"hideParticipantName"),false);
    console.log("Reversible codec experiment retained fields after binary/JSON reconstruction and deep-cloning relay.");
});

test("development console sends an explicitly confirmed advanced poll through actual offline relay",{skip:!path},async()=>{
    const {installCandidateCodec}=require("../src/utils/aiPollCodecCandidate");
    const {createDevelopmentPollTransport}=require("../src/utils/aiPollDevelopmentTransport");
    const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
    const {createOfflineRelay}=require("./fixtures/ai-poll-relay-fixture");
    const {root}=protobuf.parse(fs.readFileSync(path,"utf8"),{keepCase:true});
    const independent=root.lookupType("proto.Message");
    const fixture=await createOfflineRelay(baileys,{patchMessageBeforeSending:async m=>structuredClone(m)});
    const socket=fixture.sock,chat=fixture.recipient;
    socket.sendMessage=async()=>{throw Error("legacy_send_forbidden");};
    const restore=installCandidateCodec(baileys,{offline:true});
    let router,seq=0;
    const ctx=(text,extra={})=>({text,chat,sender:chat,isOwner:true,isGroup:false,sessionId:"poll-dev-runtime",prefix:"7",sock:socket,message:{key:{id:String(++seq),remoteJid:chat,fromMe:false}},...extra});
    const args={name:"Teste de compatibilidade",values:["Estável","Beta"],selectableCount:1,endDate:"2026-12-08T05:00:00.123Z",hideVoter:false,canAddOption:true};
    try{
        assert.throws(()=>createDevelopmentPollTransport({baileys,socket,chat,now}),/offline_only/);
        const {createDevelopmentPollStore}=require("../src/utils/aiPollDevelopmentStore");
        const sessionId="poll-dev-runtime";
        const store=createDevelopmentPollStore({offline:true,baileys,sessionId,chat,now});
        const transport=createDevelopmentPollTransport({offline:true,baileys,socket,chat,now,store,sessionId});
        await assert.rejects(transport.preparePollDelivery(ctx("",{isOwner:false}),args),/forbidden/);
        await assert.rejects(transport.preparePollDelivery(ctx("",{sock:{relayMessage:socket.relayMessage}}),args),/forbidden/);
        router=createConsoleRouter({enabled:true,enableBridge:true,now,...transport});
        await router.handle(ctx("7console wa on"));
        const preview=await router.handle(ctx("\\ wa poll-advanced "+JSON.stringify(args)));
        assert.match(preview.text,/confirmar envio/);
        assert.match(preview.text,/"hideVoter": false/);
        assert.match(preview.text,/"canAddOption": true/);
        const id=/confirmar envio ([a-f0-9]{32})/.exec(preview.text)[1];
        assert.equal(fixture.stanzas.length,0);
        assert.equal(fixture.encrypted.length,0);
        assert.equal(store.size(),0);
        const response=await router.handle(ctx("confirmar envio "+id));
        assert.match(response.text,/Envio submetido/);
        assert.equal(fixture.stanzas.length,1);
        assert.equal(fixture.stanzas[0].attrs.to,chat);
        let copies=0,companions=0;
        for(const packet of fixture.encrypted){
            const data=packet.data,pad=data.at(-1);
            assert.ok(pad>=1&&pad<=16&&data.subarray(-pad).every(x=>x===pad));
            const decoded=independent.decode(data.subarray(0,-pad));
            const inner=decoded.deviceSentMessage?.message||decoded;
            const poll=inner.pollCreationMessageV3;
            assert.ok(poll);
            assert.equal(poll.name,args.name);
            assert.deepEqual(poll.options.map(o=>o.optionName),args.values);
            assert.equal(poll.selectableOptionsCount,1);
            assert.equal(String(poll.endTime),String(Date.parse(args.endDate)));
            assert.equal(poll.hideParticipantName,false);
            assert.ok(Object.hasOwn(poll,"hideParticipantName"));
            assert.equal(poll.allowAddOption,true);
            copies++;
            if(decoded.deviceSentMessage)companions++;
        }
        assert.ok(copies>companions&&companions>0);
        await router.handle(ctx("confirmar envio "+id));
        assert.equal(fixture.stanzas.length,1);
        assert.equal(store.size(),1);
        const sentId=fixture.stanzas[0].attrs.id;
        const stored=await store.getMessage({remoteJid:chat,fromMe:true,id:sentId},sessionId);
        assert.ok(stored);
        assert.equal(stored.messageContextInfo.messageSecret.length,32);
        const before=fixture.encrypted.length;
        // Explicit synthetic retry invocation; not the inbound receipt handler.
        const device=chat.split("@")[0]+":1@s.whatsapp.net";
        const result=await socket.relayMessage(chat,stored,{messageId:sentId,participant:{jid:device,count:1}});
        assert.equal(result,sentId);
        const retried=fixture.encrypted.slice(before);
        assert.equal(retried.length,1);
        assert.equal(retried[0].jid,device);
        const data=retried[0].data,pad=data.at(-1);
        const retry=independent.decode(data.subarray(0,-pad));
        assert.equal(retry.pollCreationMessageV3.name,args.name);
        assert.equal(String(retry.pollCreationMessageV3.endTime),String(Date.parse(args.endDate)));
        assert.equal(retry.pollCreationMessageV3.hideParticipantName,false);
        assert.ok(Object.hasOwn(retry.pollCreationMessageV3,"hideParticipantName"));
        assert.equal(retry.pollCreationMessageV3.allowAddOption,true);
        assert.deepEqual(Buffer.from(retry.messageContextInfo.messageSecret),Buffer.from(stored.messageContextInfo.messageSecret));
        assert.equal(fixture.stanzas.at(-1).attrs.id,sentId);
        console.log("Development console + real relay + independently verified millisecond fields:",copies,"synthetic recipient copies; explicit stored-message retry verified; no live network.");
    }finally{
        if(router)await router.handle(ctx("7console close"));
        restore();
    }
});
