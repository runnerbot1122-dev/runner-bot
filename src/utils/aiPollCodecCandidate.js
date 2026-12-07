"use strict";
// Candidate codec for offline tests or explicitly isolated manual acceptance. No bot startup integration.
const {Reader}=require("protobufjs/minimal");
const {inspectNestedExtensions,inspectOfflineExtensions}=require("./aiPollWireAdapter");
const {validateAdvancedPoll}=require("./aiAdvancedPolls");
const fs=require("node:fs");
const path=require("node:path");
const active=new WeakSet();
function verifyLibrary(baileys){
    const actual=require("@whiskeysockets/baileys");
    const entry=require.resolve("@whiskeysockets/baileys");
    const manifest=JSON.parse(fs.readFileSync(path.join(path.dirname(entry),"../package.json"),"utf8"));
    if(manifest.name!=="@whiskeysockets/baileys"||manifest.version!=="6.7.24"||baileys?.proto?.Message!==actual.proto.Message)throw Error("codec_version_unverified");
}
const names=["endTime","hideParticipantName","allowAddOption"];
function extract(value){
    const out={};
    for(const key of names){
        if(!Object.hasOwn(value,key))continue;
        const v=value[key];
        if(key==="endTime"){
            let n;
            if(typeof v==="number")n=v;
            else if(typeof v==="string"&&/^[1-9]\d{0,15}$/.test(v))n=Number(v);
            else throw Error("invalid_extension");
            if(!Number.isSafeInteger(n)||n<=0)throw Error("invalid_extension");
            out[key]=n;
        }else{
            if(typeof v!=="boolean")throw Error("invalid_extension");
            out[key]=v;
        }
    }
    return out;
}
function installCandidateCodec(baileys,{offline=false,isolatedAcceptance=false}={}){
    if(offline===isolatedAcceptance||offline!==true&&isolatedAcceptance!==true)throw Error("offline_only");
    verifyLibrary(baileys);
    const codec=baileys?.proto?.Message?.PollCreationMessage;
    if(!codec||active.has(codec))throw Error("codec_unavailable");
    const originals={};
    for(const key of ["encode","decode","fromObject","toObject"]){
        if(typeof codec[key]!=="function")throw Error("codec_unavailable");
        originals[key]=codec[key];
    }
    const wrappers={
        encode(message,writer){
            const ext=extract(message);
            const out=originals.encode.call(codec,message,writer);
            if(Object.hasOwn(ext,"endTime"))out.uint32(72).int64(ext.endTime);
            if(Object.hasOwn(ext,"hideParticipantName"))out.uint32(80).bool(ext.hideParticipantName);
            if(Object.hasOwn(ext,"allowAddOption"))out.uint32(88).bool(ext.allowAddOption);
            return out;
        },
        decode(input,length){
            const reader=input instanceof Reader?input:Reader.create(input);
            const start=reader.pos;
            const end=length===undefined?reader.len:start+length;
            if(!Number.isInteger(end)||end<start||end>reader.len||end-start>65536)throw Error("invalid_wire");
            // Validate the nested wire before legacy decoding can discard unknown fields.
            const ext=extract(inspectNestedExtensions(reader.buf.subarray(start,end)));
            const result=originals.decode.call(codec,reader,length);
            if(reader.pos!==end)throw Error("invalid_wire");
            return Object.assign(result,ext);
        },
        fromObject(value){
            const ext=extract(value);
            return Object.assign(originals.fromObject.call(codec,value),ext);
        },
        toObject(value,options){
            const ext=extract(value);
            if(Object.hasOwn(ext,"endTime")&&options?.longs===String)ext.endTime=String(ext.endTime);
            return Object.assign(originals.toObject.call(codec,value,options),ext);
        }
    };
    // Preflight writable own properties before any modification.
    for(const key of Object.keys(wrappers)){
        const d=Object.getOwnPropertyDescriptor(codec,key);
        if(!d||!d.writable||d.value!==originals[key])throw Error("codec_unavailable");
    }
    const changed=[];
    try{
        for(const key of Object.keys(wrappers)){codec[key]=wrappers[key];changed.push(key);}
    }catch(e){
        for(const key of changed.reverse())codec[key]=originals[key];
        throw e;
    }
    active.add(codec);
    let restored=false;
    return ()=>{
        if(restored)return;
        if(Object.keys(wrappers).some(k=>codec[k]!==wrappers[k]))throw Error("codec_changed");
        for(const key of Object.keys(originals))codec[key]=originals[key];
        active.delete(codec);
        restored=true;
    };
}
// The exact Plogme 2.2.21 generator uses milliseconds in the ordinary
// and V3 branches (static audit #298). Other envelopes remain out of scope.
async function prepareOfflineCandidatePoll(args,{baileys,now=Date.now}={}){
    verifyLibrary(baileys);
    const message=baileys.proto.Message;
    if(!active.has(message.PollCreationMessage))throw Error("candidate_not_installed");
    const p=validateAdvancedPoll(args,{now});
    const key=p.selectableCount===1?"pollCreationMessageV3":"pollCreationMessage";
    const tag=key==="pollCreationMessageV3"?64:49;
    const base=await baileys.generateWAMessageContent({poll:{name:p.name,values:p.values,selectableCount:p.selectableCount}},{});
    if(!active.has(message.PollCreationMessage))throw Error("candidate_not_installed");
    const keys=Object.keys(base).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&base[k]);
    if(keys.length!==1||keys[0]!==key)throw Error("unverified_envelope");
    const ext={};
    if(Object.hasOwn(p,"endDate"))ext.endTime=Date.parse(p.endDate);
    if(Object.hasOwn(p,"hideVoter"))ext.hideParticipantName=p.hideVoter;
    if(Object.hasOwn(p,"canAddOption"))ext.allowAddOption=p.canAddOption;
    const m=message.fromObject({...base,[key]:{...base[key],...ext}});
    const bytes=Buffer.from(message.encode(m).finish());
    const observed=inspectOfflineExtensions(bytes,tag);
    if(JSON.stringify(observed)!==JSON.stringify({...ext,...(Object.hasOwn(ext,"endTime")?{endTime:String(ext.endTime)}:{})}))throw Error("extension_not_preserved");
    const decoded=message.decode(bytes),poll=decoded[key];
    if(!poll||poll.name!==p.name||poll.selectableOptionsCount!==p.selectableCount||JSON.stringify(poll.options.map(o=>o.optionName))!==JSON.stringify(p.values))throw Error("base_poll_mismatch");
    // Verify that all remaining known fields, including the poll secret, are unchanged.
    for(const k of names)delete decoded[key][k];
    if(!Buffer.from(message.encode(decoded).finish()).equals(Buffer.from(message.encode(base).finish())))throw Error("base_poll_changed");
    // The caller receives only an offline result, not a socket action.
    return {message:m,bytes,envelope:key,envelopeTag:tag,timestampUnit:Object.hasOwn(ext,"endTime")?"milliseconds":null,delivery:"disabled"};
}
module.exports={installCandidateCodec,prepareOfflineCandidatePoll};
