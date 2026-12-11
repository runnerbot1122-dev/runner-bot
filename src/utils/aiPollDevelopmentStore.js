"use strict";
// Isolated, bounded development store. No production cache or filesystem access.
const {inspectOfflineExtensions}=require("./aiPollWireAdapter");
const crypto=require("node:crypto");
const SESSION=/^[a-zA-Z0-9_-]{1,128}$/;
const CHAT=/^[0-9]{5,20}@s\.whatsapp\.net$/;
const LID_CHAT=/^[0-9]{5,20}@lid$/;
const GROUP_CHAT=/^[0-9]+(?:-[0-9]+)?@g\.us$/;
const ID=/^[a-zA-Z0-9_-]{1,128}$/;
const FIELDS=["endTime","hideParticipantName","allowAddOption"];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function createDevelopmentPollStore({offline=false,baileys,sessionId,chat,allowLid=false,allowGroup=false,now=Date.now,maxEntries=64,ttlMs=86400000}={}){
    if(offline!==true)throw Error("offline_only");
    if(!SESSION.test(sessionId||"")||!(CHAT.test(chat||"")||allowLid===true&&LID_CHAT.test(chat||"")||allowGroup===true&&GROUP_CHAT.test(chat||""))||!Number.isInteger(maxEntries)||maxEntries<1||maxEntries>256||!Number.isInteger(ttlMs)||ttlMs<1000||ttlMs>7*86400000)throw Error("invalid_store_config");
    const codec=baileys?.proto?.Message;
    if(!codec?.encode||!codec?.decode)throw Error("codec_unavailable");
    const records=new Map();
    const digest=b=>crypto.createHash("sha256").update(b).digest("hex");
    function matches(key,session){
        return session===sessionId&&key?.remoteJid===chat&&key.fromMe===true&&typeof key.id==="string"&&ID.test(key.id);
    }
    function prune(){const t=now();for(const [id,r] of records)if(r.expiresAt<=t)records.delete(id);}
    function validateBytes(bytes){
        if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>65536)throw Error("invalid_message");
        // A native codec retains these fields even after the scoped adapter is restored.
        // Do not let that bypass the lifetime of an explicitly authorized test store.
        if(!require("./aiPollCodecCandidate").isCandidateCodecActive(baileys))throw Error("extension_lost");
        const m=codec.decode(bytes);
        const keys=Object.keys(m).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&m[k]);
        if(keys.length!==1||!["pollCreationMessage","pollCreationMessageV3"].includes(keys[0]))throw Error("invalid_message");
        const envelope=keys[0],tag=envelope==="pollCreationMessageV3"?64:49,poll=m[envelope];
        const extensions=inspectOfflineExtensions(bytes,tag);
        // Do not return an advanced poll after the candidate is restored/removed.
        const observed={};
        for(const k of FIELDS)if(Object.hasOwn(poll,k))observed[k]=k==="endTime"?String(poll[k]):poll[k];
        if(!same(extensions,observed)||!Buffer.from(codec.encode(m).finish()).equals(bytes))throw Error("extension_lost");
        if(!Object.keys(extensions).length)throw Error("not_advanced_poll");
        if(!m.messageContextInfo?.messageSecret||m.messageContextInfo.messageSecret.length!==32)throw Error("missing_poll_secret");
        return {message:m,extensions};
    }
    function save(key,session,bytes){
        if(!matches(key,session))throw Error("forbidden");
        prune();
        const {extensions}=validateBytes(bytes);
        const expiry=Object.hasOwn(extensions,"endTime")?Number(extensions.endTime):Infinity;
        const expiresAt=Math.min(now()+ttlMs,expiry);
        if(expiresAt<=now())throw Error("expired");
        const hash=digest(bytes),existing=records.get(key.id);
        if(existing){
            if(existing.hash!==hash)throw Error("message_id_collision");
            return;
        }
        if(records.size>=maxEntries)throw Error("store_full");
        records.set(key.id,{bytes:Buffer.from(bytes),hash,expiresAt});
    }
    async function getMessage(key,session){
        if(!matches(key,session))return undefined;
        prune();
        const r=records.get(key.id);
        if(!r)return undefined;
        if(digest(r.bytes)!==r.hash)throw Error("message_changed");
        return validateBytes(r.bytes).message;
    }
    return Object.freeze({save,getMessage,size(){prune();return records.size;},clear(){records.clear();}});
}
module.exports={createDevelopmentPollStore};
