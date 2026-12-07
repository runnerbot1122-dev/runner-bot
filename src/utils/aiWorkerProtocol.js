"use strict";
const crypto=require("node:crypto");
const {normalizeResult}=require("./aiConsoleResult");
const HEX=/^[a-f0-9]{64}$/,ID=/^[a-f0-9]{32}$/;
const MAX_AGE=60000,MAX_PENDING=64,MAX_SEEN=2048,MAX_WIRE=131072;
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
function exact(obj,keys){
    return obj!==null&&typeof obj==="object"&&Object.getPrototypeOf(obj)===Object.prototype&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
}
function createProtocol({key,now=Date.now}={}){
    if(!Buffer.isBuffer(key)||key.length!==32)throw Error("invalid_key");
    const secret=Buffer.from(key);
    const pending=new Map(),seen=new Map(),issued=new Map();
    function prune(){
        const time=now();
        for(const m of [pending,seen,issued])for(const [id,v] of m)if(v.expiresAt<=time)m.delete(id);
    }
    function seal(kind,body){
        const payload=JSON.stringify(body);
        if(Buffer.byteLength(payload)>MAX_WIRE)throw Error("message_limit");
        return {payload,mac:crypto.createHmac("sha256",secret).update("ai-worker-v1:"+kind+"\n"+payload).digest("hex")};
    }
    function open(kind,wire){
        if(!exact(wire,["payload","mac"])||typeof wire.payload!=="string"||Buffer.byteLength(wire.payload)>MAX_WIRE||typeof wire.mac!=="string"||!HEX.test(wire.mac))throw Error("invalid_message");
        const expected=crypto.createHmac("sha256",secret).update("ai-worker-v1:"+kind+"\n"+wire.payload).digest();
        if(!crypto.timingSafeEqual(expected,Buffer.from(wire.mac,"hex")))throw Error("invalid_signature");
        return JSON.parse(wire.payload);
    }
    function draftValid(d){
        return ["javascript","javascript_async","python","command_test"].includes(d?.language)&&typeof d.source==="string"&&d.source.trim()&&Buffer.byteLength(d.source)<=16384&&!d.source.includes("\0")&&Buffer.from(d.source,"utf8").toString("utf8")===d.source&&typeof d.hash==="string"&&HEX.test(d.hash)&&hash(d.source)===d.hash;
    }
    function fresh(b){
        const time=now();
        return Number.isSafeInteger(b.issuedAt)&&Number.isSafeInteger(b.expiresAt)&&b.issuedAt<=time&&b.expiresAt>time&&b.expiresAt-b.issuedAt===MAX_AGE;
    }
    return Object.freeze({
        request(draft){
            if(!draftValid(draft))throw Error("invalid_draft");
            prune();if(pending.size>=MAX_PENDING)throw Error("busy");
            const id=crypto.randomBytes(16).toString("hex"),issuedAt=now(),expiresAt=issuedAt+MAX_AGE;
            const body={version:1,id,issuedAt,expiresAt,language:draft.language,source:draft.source,hash:draft.hash};
            const wire=seal("request",body);
            pending.set(id,{hash:draft.hash,expiresAt});
            return {id,wire};
        },
        accept(wire){
            const b=open("request",wire);
            if(!exact(b,["version","id","issuedAt","expiresAt","language","source","hash"])||b.version!==1||typeof b.id!=="string"||!ID.test(b.id)||!fresh(b)||!draftValid(b))throw Error("invalid_request");
            prune();if(seen.has(b.id))throw Error("replay");
            if(seen.size>=MAX_SEEN||issued.size>=MAX_PENDING)throw Error("busy");
            seen.set(b.id,{expiresAt:b.expiresAt});
            issued.set(b.id,{hash:b.hash,expiresAt:b.expiresAt});
            return Object.freeze({id:b.id,language:b.language,source:b.source,hash:b.hash});
        },
        respond(id,result){
            prune();const p=issued.get(id);
            if(!p)throw Error("unknown_request");
            const r=normalizeResult(result);
            const body={version:1,id,hash:p.hash,expiresAt:p.expiresAt,status:r.status,exitCode:r.exitCode,output:r.output,truncated:r.truncated};
            const wire=seal("result",body);issued.delete(id);return wire;
        },
        receive(wire){
            const b=open("result",wire);
            if(!exact(b,["version","id","hash","expiresAt","status","exitCode","output","truncated"])||b.version!==1||typeof b.id!=="string"||!ID.test(b.id)||typeof b.truncated!=="boolean"||typeof b.output!=="string"||b.output.length>3000)throw Error("invalid_result");
            prune();const p=pending.get(b.id);
            if(!p||b.hash!==p.hash||b.expiresAt!==p.expiresAt)throw Error("unknown_result");
            const r=normalizeResult(b);pending.delete(b.id);
            return Object.freeze({...r,id:b.id,hash:b.hash,truncated:r.truncated||b.truncated});
        }
    });
}
module.exports={createProtocol};
