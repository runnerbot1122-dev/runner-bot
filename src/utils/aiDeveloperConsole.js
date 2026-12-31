"use strict";
const crypto=require("node:crypto");
const {allowedOwnerChat:allowed}=require("./aiOwnerChatAccess");
const MAX_BYTES=16384,TTL=60000,MAX_PENDING=32;
function scope(ctx){
    if(!allowed(ctx)||typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128||typeof ctx.sender!=="string"||!ctx.sender||ctx.sender.length>128||typeof ctx.message.key.id!=="string"||!ctx.message.key.id)throw Error("forbidden");
    return JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);
}
function compactJavaScript(text){
    return typeof text==="string"&&/^\$(?:(?:const|let|var|await|return|throw|if|for|while|async|function|class)\b|console\s*\.)/.test(text);
}
// Compact Python is intentionally limited to recognizable code rather than conversational "~word".
function compactPython(text){
    return typeof text==="string"&&/^~(?:(?:print|[a-zA-Z_]\w*)\s*\(|(?:import|from|def|class|for|while|if|try|with|raise|assert|async|pass|return|del|global|nonlocal)\b|[a-zA-Z_]\w*\s*(?:=|\+=|-=|\*=|\/=)|#)/u.test(text);
}
function parseConsole(text){
    if(typeof text!=="string")return null;
    const match=/^([$\u007e\\])(?:[ \t]+|\r?\n)([\s\S]*)$/.exec(text);
    const compact=!match&&compactJavaScript(text),python=!match&&compactPython(text);
    if(!match&&!compact&&!python)return null;
    const language=compact?"javascript_async":python?"python":match[1]==="$"?"javascript":match[1]==="~"?"python":"shell";
    const source=compact||python?text.slice(1):match[2];
    if(!source.trim()||Buffer.byteLength(source)>MAX_BYTES||source.includes("\0")||Buffer.from(source,"utf8").toString("utf8")!==source)throw Error("invalid_source");
    return {language,source};
}
// In-memory, one-use proposals. No subprocess, network or socket access in this module.
function createConsole({now=Date.now,enablePython=false}={}){
    const pending=new Map();
    function prune(){const time=now();for(const [id,p] of pending)if(p.expiresAt<=time)pending.delete(id);}
    return Object.freeze({
        propose(ctx){
            const owner=scope(ctx);
            const request=parseConsole(ctx.text);
            if(!request)throw Error("invalid_request");
            if(!["javascript","javascript_async"].includes(request.language)&&!(enablePython===true&&request.language==="python"))throw Error("runtime_unavailable");
            prune();
            if(pending.size>=MAX_PENDING)throw Error("busy");
            if([...pending.values()].some(p=>p.owner===owner))throw Error("pending_confirmation");
            const id=crypto.randomBytes(16).toString("hex");
            const hash=crypto.createHash("sha256").update(request.source,"utf8").digest("hex");
            const expiresAt=now()+TTL;
            pending.set(id,{owner,origin:ctx.message.key.id,language:request.language,source:request.source,hash,expiresAt});
            return {id,language:request.language,hash,bytes:Buffer.byteLength(request.source),expiresAt};
        },
        confirm(ctx,id){
            const owner=scope(ctx);prune();
            if(typeof id!=="string"||!/^[a-f0-9]{32}$/.test(id))throw Error("invalid_confirmation");
            const p=pending.get(id);
            if(!p||p.owner!==owner||p.origin===ctx.message.key.id)throw Error("invalid_confirmation");
            if(ctx.text!=="confirmar "+id)throw Error("invalid_confirmation");
            pending.delete(id);
            return {language:p.language,source:p.source,hash:p.hash};
        },
        cancel(ctx,id){
            const owner=scope(ctx);prune();
            const p=pending.get(id);
            if(!p||p.owner!==owner)return false;
            pending.delete(id);return true;
        }
    });
}
module.exports={parseConsole,createConsole,compactJavaScript,compactPython};
