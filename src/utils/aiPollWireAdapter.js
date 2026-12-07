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
async function encodeOfflinePoll(args,{baileys,now=Date.now,timestampUnit}={}){
    const p=validateAdvancedPoll(args,{now});
    if(Object.hasOwn(p,"endDate")&&!["seconds","milliseconds"].includes(timestampUnit))throw Error("timestamp_unit_required");
    const lib=baileys||require("@whiskeysockets/baileys");
    const codec=lib.proto.Message;
    const raw=await lib.generateWAMessageContent({poll:{name:p.name,values:p.values,selectableCount:p.selectableCount}},{});
    const original=Buffer.from(codec.encode(codec.fromObject(raw)).finish());
    const decoded=codec.decode(original);
    const keys=Object.keys(decoded).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&decoded[k]);
    if(keys.length!==1||!Object.hasOwn(ENVELOPES,keys[0]))throw Error("unverified_envelope");
    const key=keys[0],tag=ENVELOPES[key],poll=decoded[key];
    if(poll.name!==p.name||poll.selectableOptionsCount!==p.selectableCount||JSON.stringify(poll.options.map(o=>o.optionName))!==JSON.stringify(p.values))throw Error("base_poll_mismatch");
    const outer=fields(original),matches=outer.filter(f=>f.tag===tag);
    if(matches.length!==1||matches[0].wire!==2)throw Error("invalid_wire");
    const nested=matches[0].data;
    if(fields(nested).some(f=>[9,10,11].includes(f.tag)))throw Error("extension_collision");
    const extension=[];
    if(Object.hasOwn(p,"endDate"))extension.push(scalar(9,timestampUnit==="seconds"?Math.floor(Date.parse(p.endDate)/1000):Date.parse(p.endDate)));
    if(Object.hasOwn(p,"hideVoter"))extension.push(scalar(10,p.hideVoter?1:0));
    if(Object.hasOwn(p,"canAddOption"))extension.push(scalar(11,p.canAddOption?1:0));
    const extended=Buffer.concat([nested,...extension]);
    const bytes=Buffer.concat(outer.map(f=>f===matches[0]?lengthField(tag,extended):f.raw));
    if(bytes.length>MAX)throw Error("invalid_wire");
    // Ensure the legacy decoder sees exactly the same known data.
    const roundtrip=Buffer.from(codec.encode(codec.decode(bytes)).finish());
    if(!roundtrip.equals(original))throw Error("base_poll_changed");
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
module.exports={encodeOfflinePoll,inspectOfflineExtensions,inspectNestedExtensions};
