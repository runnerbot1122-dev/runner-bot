"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {createHash,randomUUID}=require("node:crypto");
const MODES=Object.freeze(["owner","tag","all","off"]);
const STICKERS=Object.freeze(["deboche","silencio"]);
const DEFAULT=Object.freeze({mode:"owner",sticker:"deboche",explicit:false});
const validChat=chat=>typeof chat==="string"&&/^[0-9-]+@(g\.us|s\.whatsapp\.net|lid)$/.test(chat);
function normalizeJid(value){
    const m=/^(\d+)(?::\d+)?@(s\.whatsapp\.net|c\.us|lid)$/.exec(String(value||"").toLowerCase());
    return m ? m[1]+"@"+(m[2]==="c.us"?"s.whatsapp.net":m[2]) : "";
}
function chatKey(ctx){
    const account=typeof ctx.sessionId==="string"&&ctx.sessionId.trim()?ctx.sessionId:normalizeJid(ctx.sock?.user?.id);
    if(!account||account.length>256||!validChat(ctx.chat))throw Error("Invalid chatbot scope");
    return createHash("sha256").update(JSON.stringify([account,ctx.chat])).digest("hex");
}
function createSettingsStore(file=path.join(__dirname,"../sessions/.ai-chatbot.json")){
    const max=1000;
    function read(){
        let data;
        try{
            if(fs.statSync(file).size>256*1024)throw Error("Chatbot settings capacity exceeded");
            data=JSON.parse(fs.readFileSync(file,"utf8"));
        }catch(e){if(e.code==="ENOENT")return {};throw e;}
        if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).length>max||
            !Object.entries(data).every(([k,v])=>/^[0-9a-f]{64}$/.test(k)&&v&&MODES.includes(v.mode)&&STICKERS.includes(v.sticker)&&typeof v.explicit==="boolean"))throw Error("Invalid chatbot settings");
        return data;
    }
    function write(data){
        fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
        const temp=file+"."+randomUUID()+".tmp";
        let fd;
        try{
            fd=fs.openSync(temp,"wx",0o600);
            fs.writeFileSync(fd,JSON.stringify(data),"utf8");fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
            fs.renameSync(temp,file);
        }finally{
            if(fd!==undefined)fs.closeSync(fd);
            try{fs.unlinkSync(temp);}catch(e){if(e.code!=="ENOENT")throw e;}
        }
    }
    return {
        get(ctx){const value=read()[chatKey(ctx)];return value?{...value}:{...DEFAULT};},
        set(ctx,patch){
            if(ctx.isOwner!==true)throw Error("Owner required");
            const key=chatKey(ctx),data=read();
            const next={mode:data[key]?.mode||DEFAULT.mode,sticker:data[key]?.sticker||DEFAULT.sticker,...patch};
            if(Object.keys(patch).some(k=>!["mode","sticker"].includes(k))||!MODES.includes(next.mode)||!STICKERS.includes(next.sticker))throw Error("Invalid chatbot settings");
            if(!data[key]&&Object.keys(data).length>=max)throw Error("Chatbot settings capacity exceeded");
            next.explicit=Object.hasOwn(patch,"mode")||data[key]?.explicit===true;
            data[key]=next;write(data);return {...next};
        }
    };
}
function normalizeName(value){return String(value||"").normalize("NFKC").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();}
function addressed(ctx,botName){
    const own=new Set([ctx.sock?.user?.id,ctx.sock?.user?.lid,ctx.sock?.user?.jid].map(normalizeJid).filter(Boolean));
    let content=ctx.message?.message;
    for(let i=0;i<5&&content;i++){
        const nested=content.ephemeralMessage?.message||content.viewOnceMessage?.message||content.viewOnceMessageV2?.message||content.documentWithCaptionMessage?.message;
        if(!nested)break;
        content=nested;
    }
    const info=content?.extendedTextMessage?.contextInfo||content?.imageMessage?.contextInfo||content?.videoMessage?.contextInfo||content?.documentMessage?.contextInfo||{};
    const tagged=Array.isArray(info.mentionedJid)&&info.mentionedJid.some(j=>own.has(normalizeJid(j)));
    const quoted=Boolean(info.stanzaId&&info.quotedMessage&&own.has(normalizeJid(info.participant)));
    const name=normalizeName(botName);
    const text=normalizeName(ctx.text);
    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    const called=name.length>=2&&name.length<=40&&new RegExp("(^|[^\\p{L}\\p{N}_])"+escaped+"($|[^\\p{L}\\p{N}_])","u").test(text);
    return tagged||quoted||called;
}
function decide(ctx,settings,botName,continuous=false){
    if(!validChat(ctx.chat)||ctx.message?.key?.fromMe!==false||!ctx.message?.key?.id||ctx.isCommand||ctx.isInternal||!String(ctx.text||"").trim()||settings.mode==="off")return "ignore";
    const sender=normalizeJid(ctx.sender);
    if(!sender||[ctx.sock?.user?.id,ctx.sock?.user?.lid,ctx.sock?.user?.jid].map(normalizeJid).includes(sender))return "ignore";
    const direct=addressed(ctx,botName);
    if(settings.mode==="owner"){
        if(ctx.isOwner!==true)return direct?"sticker":"ignore";
        // In groups without explicit configuration, require direct address or individual opt-in.
        return !ctx.chat.endsWith("@g.us")||direct||settings.explicit||continuous?"ai":"ignore";
    }
    if(settings.mode==="tag")return direct?"ai":"ignore";
    if(settings.mode==="all")return "ai";
    return "ignore";
}
function createLimiter(now=Date.now){
    const seen=new Map(),lastSender=new Map(),lastChat=new Map(),lastNotice=new Map();
    function trim(map,cutoff){for(const [k,v] of map)if(v<=cutoff)map.delete(k);while(map.size>=4000)map.delete(map.keys().next().value);}
    function classify(ctx,action){
        const t=now(),chat=chatKey(ctx),sender=chat+":"+normalizeJid(ctx.sender),id=chat+":"+ctx.message.key.id;
        trim(seen,t-300000);trim(lastSender,t-60000);trim(lastChat,t-60000);
        if(seen.has(id))return "duplicate";
        seen.set(id,t);
        if(t-(lastSender.get(sender)??-Infinity)<(action==="sticker"?15000:8000)||t-(lastChat.get(chat)??-Infinity)<3000)return "throttled";
        lastSender.set(sender,t);lastChat.set(chat,t);return "accepted";
    }
    const allow=(ctx,action)=>classify(ctx,action)==="accepted";
    // Preserve the boolean contract for existing voice callers.
    allow.classify=classify;
    allow.notice=(ctx)=>{
        const t=now(),chat=chatKey(ctx);
        trim(lastNotice,t-60000);
        if(t-(lastNotice.get(chat)??-Infinity)<8000)return false;
        lastNotice.set(chat,t);return true;
    };
    return allow;
}
function privateThrottleNotice(ctx){
    const key=ctx?.message?.key;
    return ctx?.naturalOwnerVerified===true&&ctx.isOwner===true&&ctx.isGroup===false&&
        /^[0-9]+@(s\.whatsapp\.net|lid)$/.test(ctx.chat)&&ctx.sender===ctx.chat&&
        key?.fromMe===false&&key.remoteJid===ctx.chat&&!ctx.isInternal&&!ctx.isCommand;
}
const settings=createSettingsStore(),allow=createLimiter();
function createRouter({settings,allow,botName,getMode,answer,sendSticker,onThrottle}){
    return async ctx=>{
        if(ctx.isCommand||ctx.isInternal||!validChat(ctx.chat))return false;
        const config=settings.get(ctx);
        const active=getMode(ctx);
        const action=decide(ctx,config,botName(),!!active);
        if(action==="ignore")return false;
        const admission=typeof allow.classify==="function"?allow.classify(ctx,action):allow(ctx,action)?"accepted":"suppressed";
        if(admission!=="accepted"){
            if(admission==="throttled"&&action==="ai"&&privateThrottleNotice(ctx)&&typeof onThrottle==="function"&&allow.notice?.(ctx)){
                // A notice is not a retry, a new task, or evidence of provider failure.
                // Even an uncertain notice submission must not fall through to another route.
                try{await onThrottle(ctx);}catch{console.warn("[IA:chatbot] throttle_notice_submission_uncertain");}
            }
            return true;
        }
        if(action==="sticker")await sendSticker(ctx,config.sticker);
        else await answer(ctx,active?.provider||"gemini");
        return true;
    };
}
module.exports={MODES,STICKERS,normalizeJid,createSettingsStore,addressed,decide,createLimiter,createRouter,settings,allow};
