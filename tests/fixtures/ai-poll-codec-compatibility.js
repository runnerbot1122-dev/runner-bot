"use strict";
// Isolated compatibility experiment. Never install in the running bot.
const {Reader}=require("protobufjs/minimal");
const {inspectNestedExtensions}=require("../../src/utils/aiPollWireAdapter");
const active=new WeakSet();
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
function installTestCodec(baileys){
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
    for(const key of Object.keys(wrappers))codec[key]=wrappers[key];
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
module.exports={installTestCodec};
