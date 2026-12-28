"use strict";
// Offline codec experiment only. This module never opens a socket, patches Baileys,
// modifies a session, or enables delivery. Tags verified against pinned schemas.
const {validateAdvancedPoll}=require("./aiAdvancedPolls");
const ENVELOPES=Object.freeze({pollCreationMessage:49,pollCreationMessageV2:60,pollCreationMessageV3:64});
const MAX=65536;
function varint(value){
    let n=BigInt(value);
    if(n<0n||n>0x7fffffffffffffffn)throw Error("invalid_varint");
    const out=[];
    while(n>127n){out.push(Number(n&127n)|128);n>>=7n;}
    out.push(Number(n));return Buffer.from(out);
}
function readVarint(b,pos){
    let n=0n;
    for(let i=0;i<10&&pos<b.length;i++){
        const byte=b[pos++];
        n|=BigInt(byte&127)<<BigInt(i*7);
        if(!(byte&128)){if(i===9&&byte>1)throw Error("invalid_wire");return {n,pos};}
    }
    throw Error("invalid_wire");
}
function fields(input){
    const b=Buffer.from(input);
    if(!b.length||b.length>MAX)throw Error("invalid_wire");
    const out=[];
    for(let pos=0;pos<b.length;){
        const start=pos,k=readVarint(b,pos);pos=k.pos;
        const tag=Number(k.n>>3n),wire=Number(k.n&7n);
        if(!Number.isSafeInteger(tag)||tag<1||tag>536870911||out.length>=512)throw Error("invalid_wire");
        let data,value;
        if(wire===0){const v=readVarint(b,pos);pos=v.pos;value=v.n;}
        else if(wire===2){
            const len=readVarint(b,pos);pos=len.pos;
            if(len.n>BigInt(b.length-pos))throw Error("invalid_wire");
            const end=pos+Number(len.n);data=b.subarray(pos,end);pos=end;
        }else if(wire===1)pos+=8;
        else if(wire===5)pos+=4;
        else throw Error("invalid_wire");
        if(pos>b.length)throw Error("invalid_wire");
        out.push({tag,wire,data,value,raw:b.subarray(start,pos)});
    }
    return out;
}
function lengthField(tag,data){return Buffer.concat([varint(tag*8+2),varint(data.length),data]);}
function scalar(tag,value){return Buffer.concat([varint(tag*8),varint(value)]);}
// Gitplog's native basic poll generator explicitly writes false defaults.
 // The historical offline experiment distinguishes absence from explicit false.
 // Normalize only those defaults on the synthetic base, never a received poll.
 function normalizeOfflineBase(lib,raw){
    const version=require("./aiPollSdkVersion").sdkVersion(lib),codec=lib.proto.Message;
    // Remove nullish optional fields before calling a historical strict codec wrapper.
    // This does not remove explicit false, zero, or a real expiry.
    let input=raw;
    if(version==="1.1.1"){
        const rawKeys=Object.keys(raw).filter(k=>Object.hasOwn(ENVELOPES,k)&&raw[k]);
        if(rawKeys.length!==1)throw Error("unverified_envelope");
        const key=rawKeys[0],poll={...raw[key]};
        for(const name of ["endTime","hideParticipantName","allowAddOption"])if(Object.hasOwn(poll,name)&&poll[name]==null)delete poll[name];
        input={...raw,[key]:poll};
    }
    const base=codec.decode(codec.encode(codec.fromObject(input)).finish());
    const keys=Object.keys(base).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&base[k]);
    if(keys.length!==1||!Object.hasOwn(ENVELOPES,keys[0]))throw Error("unverified_envelope");
    if(version==="1.1.1"){
        const poll=base[keys[0]];
        for(const name of ["hideParticipantName","allowAddOption"]){
            if(Object.hasOwn(poll,name)){
                if(poll[name]!==false)throw Error("unexpected_poll_default");
                delete poll[name];
            }
        }
    }
    return base;
 }
async function encodeOfflinePoll(args,{baileys,now=Date.now,timestampUnit}={}){
    const p=validateAdvancedPoll(args,{now});
    if(Object.hasOwn(p,"endDate")&&!["seconds","milliseconds"].includes(timestampUnit))throw Error("timestamp_unit_required");
    const lib=baileys||require("@whiskeysockets/baileys");
    const codec=lib.proto.Message;
    const raw=await lib.generateWAMessageContent({poll:{name:p.name,values:p.values,selectableCount:p.selectableCount}},{});
    const original=Buffer.from(codec.encode(normalizeOfflineBase(lib,raw)).finish());
    const decoded=codec.decode(original);
    const keys=Object.keys(decoded).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&decoded[k]);
    if(keys.length!==1||!Object.hasOwn(ENVELOPES,keys[0]))throw Error("unverified_envelope");
    const key=keys[0],tag=ENVELOPES[key],poll=decoded[key];
    if(poll.name!==p.name||poll.selectableOptionsCount!==p.selectableCount||JSON.stringify(poll.options.map(o=>o.optionName))!==JSON.stringify(p.values))throw Error("base_poll_mismatch");
    const outer=fields(original),matches=outer.filter(f=>f.tag===tag);
    if(matches.length!==1||matches[0].wire!==2)throw Error("invalid_wire");
    const nested=matches[0].data;
    if(fields(nested).some(f=>[9,10,11].includes(f.tag)))throw Error("extension_collision");
    const ext={};
    if(Object.hasOwn(p,"endDate"))ext.endTime=timestampUnit==="seconds"?Math.floor(Date.parse(p.endDate)/1000):Date.parse(p.endDate);
    if(Object.hasOwn(p,"hideVoter"))ext.hideParticipantName=p.hideVoter;
    if(Object.hasOwn(p,"canAddOption"))ext.allowAddOption=p.canAddOption;
    const version=require("./aiPollSdkVersion").sdkVersion(lib);
    let bytes;
    if(["7.2.1","1.1.1"].includes(version)){
        // Both reviewed native codecs recognize these fields; do not append them manually.
        bytes=Buffer.from(codec.encode(codec.fromObject({...decoded,[key]:{...poll,...ext}})).finish());
        const observed=inspectOfflineExtensions(bytes,tag);
        const expected={...ext,...(Object.hasOwn(ext,"endTime")?{endTime:String(ext.endTime)}:{})};
        if(JSON.stringify(observed)!==JSON.stringify(expected))throw Error("extension_not_preserved");
    }else{
        const extension=[];
        if(Object.hasOwn(ext,"endTime"))extension.push(scalar(9,ext.endTime));
        if(Object.hasOwn(ext,"hideParticipantName"))extension.push(scalar(10,ext.hideParticipantName?1:0));
        if(Object.hasOwn(ext,"allowAddOption"))extension.push(scalar(11,ext.allowAddOption?1:0));
        bytes=Buffer.concat(outer.map(f=>f===matches[0]?lengthField(tag,Buffer.concat([nested,...extension])):f.raw));
    }
    if(bytes.length>MAX)throw Error("invalid_wire");
    // Known fields must remain byte-identical in both SDKs after removing the extensions.
    const reconstructed=codec.decode(bytes);
    for(const k of ["endTime","hideParticipantName","allowAddOption"])delete reconstructed[key][k];
    if(!Buffer.from(codec.encode(reconstructed).finish()).equals(original))throw Error("base_poll_changed");
    return {bytes,envelope:key,envelopeTag:tag,delivery:"disabled",timestampUnit:Object.hasOwn(p,"endDate")?timestampUnit:null};
}
function inspectOfflineExtensions(bytes,envelopeTag){
    if(!Object.values(ENVELOPES).includes(envelopeTag))throw Error("unverified_envelope");
    const match=fields(bytes).filter(f=>f.tag===envelopeTag);
    if(match.length!==1||match[0].wire!==2)throw Error("invalid_wire");
    return inspectNestedExtensions(match[0].data);
}
function inspectNestedExtensions(bytes){
    const out={};
    if(bytes.length===0)return out;
    for(const f of fields(bytes)){
        const key={9:"endTime",10:"hideParticipantName",11:"allowAddOption"}[f.tag];
        if(!key)continue;
        if(f.wire!==0||Object.hasOwn(out,key)||f.value>0x7fffffffffffffffn)throw Error("invalid_wire");
        if(f.tag===9)out[key]=f.value.toString();
        else {if(f.value!==0n&&f.value!==1n)throw Error("invalid_wire");out[key]=f.value===1n;}
    }
    return out;
}
module.exports={encodeOfflinePoll,inspectOfflineExtensions,inspectNestedExtensions,normalizeOfflineBase};
