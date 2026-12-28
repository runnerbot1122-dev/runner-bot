"use strict";
// Candidate codec for offline tests or explicitly isolated manual acceptance. No bot startup integration.
const {Reader,util}=require("protobufjs/minimal");
const {inspectNestedExtensions,inspectOfflineExtensions,normalizeOfflineBase}=require("./aiPollWireAdapter");
const {validateAdvancedPoll}=require("./aiAdvancedPolls");
const {sdkVersion}=require("./aiPollSdkVersion");
const active=new WeakSet();
const verifyLibrary=sdkVersion;
const names=["endTime","hideParticipantName","allowAddOption"];
function extract(value,native=false){
    const out={};
    for(const key of names){
        if(!Object.hasOwn(value,key))continue;
        const v=value[key];
        // Native protobuf constructors may expose absent optional fields as null/undefined.
        // The public argument validator still rejects null input.
        if(native&&v==null)continue;
        if(key==="endTime"){
            let n;
            if(typeof v==="number")n=v;
            else if(native&&typeof v==="bigint"){
                if(v<=0n||v>BigInt(Number.MAX_SAFE_INTEGER))throw Error("invalid_extension");
                n=Number(v);
            }
            else if(typeof v==="string"&&/^[1-9]\d{0,15}$/.test(v))n=Number(v);
            else if(typeof util.Long?.isLong==="function"&&util.Long.isLong(v)){
                // Native protobuf implementations may represent int64 as Long.
                const digits=v.toString();
                if(!/^[1-9]\d{0,15}$/.test(digits))throw Error("invalid_extension");
                n=Number(digits);
                if(String(n)!==digits)throw Error("invalid_extension");
            }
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
    const native=["7.2.1","1.1.1"].includes(verifyLibrary(baileys));
    const codec=baileys?.proto?.Message?.PollCreationMessage;
    if(!codec||active.has(codec))throw Error("codec_unavailable");
    const originals={};
    for(const key of ["encode","decode","fromObject","toObject"]){
        if(typeof codec[key]!=="function")throw Error("codec_unavailable");
        originals[key]=codec[key];
    }
    const wrappers={
        encode(message,writer){
            const ext=extract(message,native);
            const out=originals.encode.call(codec,message,writer);
            // The reviewed native encoders already write extensions. Never duplicate tags.
            if(native)return out;
            if(Object.hasOwn(ext,"endTime"))out.uint32(72).int64(ext.endTime);
            if(Object.hasOwn(ext,"hideParticipantName"))out.uint32(80).bool(ext.hideParticipantName);
            if(Object.hasOwn(ext,"allowAddOption"))out.uint32(88).bool(ext.allowAddOption);
            return out;
        },
        decode(input,length){
            const existing=input&&Number.isInteger(input.pos)&&Number.isInteger(input.len)&&input.buf;
            const reader=existing?input:Reader.create(input);
            const start=reader.pos;
            const end=length===undefined?reader.len:start+length;
            if(!Number.isInteger(end)||end<start||end>reader.len||end-start>65536)throw Error("invalid_wire");
            // Validate the nested wire before legacy decoding can discard unknown fields.
            const ext=extract(inspectNestedExtensions(reader.buf.subarray(start,end)));
            const result=originals.decode.call(codec,existing?reader:input,length);
            if(existing&&reader.pos!==end)throw Error("invalid_wire");
            if(native){
                for(const k of names){
                    if((Object.hasOwn(result,k)&&result[k]!=null)!==Object.hasOwn(ext,k))throw Error("extension_not_preserved");
                    if(Object.hasOwn(ext,k)&&(k==="endTime"?String(result[k])!==String(ext[k]):result[k]!==ext[k]))throw Error("extension_not_preserved");
                }
            }
            if(native)for(const k of names)if(Object.hasOwn(result,k)&&result[k]==null)delete result[k];
            return Object.assign(result,ext);
        },
        fromObject(value){
            const ext=extract(value,native);
            return Object.assign(originals.fromObject.call(codec,value),ext);
        },
        toObject(value,options){
            const ext=extract(value,native);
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
    const raw=await baileys.generateWAMessageContent({poll:{name:p.name,values:p.values,selectableCount:p.selectableCount}},{});
    const base=normalizeOfflineBase(baileys,raw);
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
function isCandidateCodecActive(baileys){return active.has(baileys?.proto?.Message?.PollCreationMessage);}
module.exports={installCandidateCodec,prepareOfflineCandidatePoll,isCandidateCodecActive};
