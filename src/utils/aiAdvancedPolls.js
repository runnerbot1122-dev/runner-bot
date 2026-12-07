"use strict";
const KEYS=new Set(["name","values","selectableCount","endDate","hideVoter","canAddOption"]);
function label(value,max){
    if(typeof value!=="string"||!value.trim()||Buffer.byteLength(value)>max||Buffer.from(value,"utf8").toString("utf8")!==value||/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(value))throw Error("invalid_poll");
    return value.trim();
}
function validateAdvancedPoll(a,{now=Date.now}={}){
    if(!a||Object.getPrototypeOf(a)!==Object.prototype||Object.keys(a).some(k=>!KEYS.has(k))||!["name","values","selectableCount"].every(k=>Object.hasOwn(a,k)))throw Error("invalid_poll");
    if(!Array.isArray(a.values)||a.values.length<2||a.values.length>8||!Number.isInteger(a.selectableCount)||a.selectableCount<0||a.selectableCount>a.values.length)throw Error("invalid_poll");
    const values=Array.from(a.values,v=>label(v,100));
    if(new Set(values.map(v=>v.normalize("NFKC").toLowerCase())).size!==values.length)throw Error("duplicate_options");
    const p={name:label(a.name,150),values,selectableCount:a.selectableCount};
    if(Object.hasOwn(a,"endDate")){
        const t=typeof a.endDate==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(a.endDate)?Date.parse(a.endDate):NaN;
        const current=now();
        if(!Number.isFinite(t)||new Date(t).toISOString()!==a.endDate||t<=current||t>current+7*86400000)throw Error("invalid_poll_expiry");
        p.endDate=a.endDate;
    }
    for(const key of ["hideVoter","canAddOption"]){
        if(Object.hasOwn(a,key)){
            if(typeof a[key]!=="boolean")throw Error("invalid_poll");
            p[key]=a[key];
        }
    }
    return p;
}
function sendContent(p,{now=Date.now}={}){
    const poll=validateAdvancedPoll(p,{now});
    if(Object.hasOwn(poll,"endDate"))poll.endDate=new Date(poll.endDate);
    return {poll};
}
async function verifyAdvancedPoll(p,{baileys,now=Date.now}={}){
    const content=sendContent(p,{now});
    const lib=baileys||require("@whiskeysockets/baileys");
    const codec=lib?.proto?.Message;
    if(typeof lib.generateWAMessageContent!=="function"||typeof codec?.fromObject!=="function"||typeof codec.encode!=="function"||typeof codec.decode!=="function")throw Error("poll_codec_unavailable");
    const raw=await lib.generateWAMessageContent(content,{});
    const decoded=codec.decode(codec.encode(codec.fromObject(raw)).finish());
    const entries=Object.keys(decoded||{}).filter(k=>/^pollCreationMessage(?:V[0-9]+)?$/.test(k)&&decoded[k]);
    if(entries.length!==1)throw Error("poll_codec_unavailable");
    const wire=decoded[entries[0]],unsupported=[];
    if(wire.name!==p.name||!Array.isArray(wire.options)||JSON.stringify(wire.options.map(o=>o.optionName))!==JSON.stringify(p.values)||wire.selectableOptionsCount!==p.selectableCount)unsupported.push("seleção ou opções");
    if(Object.hasOwn(p,"endDate")&&(!Object.hasOwn(wire,"endDate")||![Date.parse(p.endDate),Math.floor(Date.parse(p.endDate)/1000)].includes(Number(wire.endDate))))unsupported.push("expiração");
    for(const [key,title] of [["hideVoter","privacidade dos votos"],["canAddOption","adição de opções"]]){
        if(Object.hasOwn(p,key)&&(!Object.hasOwn(wire,key)||wire[key]!==p[key]))unsupported.push(title);
    }
    return {supported:unsupported.length===0,unsupported};
}
module.exports={validateAdvancedPoll,sendContent,verifyAdvancedPoll};
