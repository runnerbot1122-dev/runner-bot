"use strict";
const crypto=require("node:crypto");
const {validateAdvancedPoll,sendContent,verifyAdvancedPoll}=require("./aiAdvancedPolls");
const {allowedOwnerChat:allowed}=require("./aiOwnerChatAccess");
const {prepare:prepareCodyDelivery}=require("./aiCodyConsoleDelivery");
const {normalizeRemoteImageUrl}=require("./gitplogPollRemoteAssets");
const TTL=60000,MAX_PENDING=16,MAX_RECENT=128;
function scope(ctx){
    if(!allowed(ctx)||typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128||typeof ctx.sender!=="string"||!ctx.sender||ctx.sender.length>128||typeof ctx.message.key.id!=="string"||!ctx.message.key.id||ctx.message.key.id.length>128)throw Error("forbidden");
    return JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);
}
function exact(obj,keys){return obj!==null&&typeof obj==="object"&&Object.getPrototypeOf(obj)===Object.prototype&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));}
function text(value,max,multiline=false){
    if(typeof value!=="string"||!value.trim()||Buffer.byteLength(value)>max||Buffer.from(value,"utf8").toString("utf8")!==value||/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(value)||(!multiline&&value.includes("\n")))throw Error("invalid_content");
    return value.trim();
}
function validate(request,{now=Date.now}={}){
    if(!exact(request,["operation","arguments"]))throw Error("invalid_request");
    const a=request.arguments;
    if(request.operation==="send_text"){
        if(!exact(a,["text"]))throw Error("invalid_arguments");
        return {operation:"send_text",content:{text:text(a.text,1500,true)}};
    }
    if(request.operation==="create_poll"){
        if(!exact(a,["name","values","selectableCount"])||!Array.isArray(a.values)||a.values.length<2||a.values.length>8||a.selectableCount!==1)throw Error("invalid_arguments");
        const name=text(a.name,150),values=Array.from(a.values,v=>text(v,100));
        if(new Set(values.map(v=>v.normalize("NFKC").toLowerCase())).size!==values.length)throw Error("duplicate_options");
        return {operation:"create_poll",content:{poll:{name,values,selectableCount:1}}};
    }
    if(request.operation==="create_advanced_poll")return {operation:request.operation,content:{poll:validateAdvancedPoll(a,{now})}};
    if(request.operation==="cody_sticker"){
        if(!exact(a,["stickerUrl","audioUrl"]))throw Error("invalid_arguments");
        return {operation:request.operation,content:{stickerUrl:normalizeRemoteImageUrl(a.stickerUrl).toString(),audioUrl:normalizeRemoteImageUrl(a.audioUrl).toString()}};
    }
    if(request.operation==="cody_card"){
        if(!exact(a,["title","subtitle","text","thumbnailUrl","buttons"])||!Array.isArray(a.buttons)||a.buttons.length<1||a.buttons.length>3)throw Error("invalid_arguments");
        const buttons=a.buttons.map(b=>{if(!exact(b,["id","text"]))throw Error("invalid_arguments");return {id:text(b.id,100),text:text(b.text,50)};});
        if(new Set(buttons.map(b=>b.id)).size!==buttons.length)throw Error("invalid_arguments");
        return {operation:request.operation,content:{title:text(a.title,100),subtitle:text(a.subtitle,160),text:text(a.text,600,true),thumbnailUrl:normalizeRemoteImageUrl(a.thumbnailUrl).toString(),buttons}};
    }
    throw Error("unsupported_operation");
}
// Explicit owner commands can opt into private direct delivery; other callers require a preview.
// Never connect raw script stdout or arbitrary model calls directly to this dispatcher.
function createBridge({enabled=false,now=Date.now,sendTimeoutMs=15000,verifyPoll=verifyAdvancedPoll,preparePollDelivery,directPrivateDelivery=false,directGroupDelivery=false}={}){
    if(!Number.isInteger(sendTimeoutMs)||sendTimeoutMs<50||sendTimeoutMs>30000)throw Error("invalid_timeout");
    const pending=new Map(),recent=new Map(),seenDirect=new Map();
    let active=false;
    function authorize(ctx){if(enabled!==true)throw Error("bridge_disabled");return scope(ctx);}
    function prune(){const t=now();for(const m of [pending,recent,seenDirect])for(const [id,p] of m)if(p.expiresAt<=t)m.delete(id);}
    async function submit(ctx,owner,p){
        recent.set(owner,{expiresAt:now()+TTL});active=true;
            let timer,expired=false,started=false;
            // A deadline releases the caller, not the in-flight delivery lock.
            // The underlying Baileys send may still finish; never retry it automatically.
            const operation=p.approved.operation;
            const outcome=(status,extra={})=>({operation,status,...extra});
            const delivery=Promise.resolve().then(async()=>{
                let content=structuredClone(p.approved.content),submitPrepared;
                if(operation==="create_advanced_poll"){
                    let verified;
                    try{verified=await verifyPoll(structuredClone(content.poll),{now,ctx});}
                    catch{return outcome("not_sent");}
                    if(verified?.supported!==true)return outcome("unsupported");
                    if(expired||now()>=p.expiresAt)return outcome("not_sent");
                    try{
                        if(typeof preparePollDelivery==="function"){
                            // A trusted adapter prepares a specific approved poll without sending.
                            // No model-supplied function or alternate destination is accepted.
                            submitPrepared=await preparePollDelivery(ctx,structuredClone(content.poll),{now});
                            if(typeof submitPrepared!=="function")return outcome("not_sent");
                        }else content=sendContent(content.poll,{now});
                    }catch{return outcome("not_sent");}
                }
                if(operation==="cody_card"||operation==="cody_sticker"){
                    try{submitPrepared=await prepareCodyDelivery(ctx,{operation,arguments:content});}
                    catch{return outcome("not_sent");}
                    if(typeof submitPrepared!=="function")return outcome("not_sent");
                }
                if(expired||now()>=p.expiresAt||!allowed(ctx)||scope(ctx)!==owner)return outcome("not_sent");
                started=true;
                const r=await (submitPrepared?submitPrepared():ctx.sock.sendMessage(ctx.chat,content));
                return outcome(r?.key?.id&&r.key.remoteJid===ctx.chat?"submitted":"unconfirmed");
            }).catch(()=>outcome(started?"unconfirmed":"not_sent")).finally(()=>{active=false;});
            const deadline=new Promise(resolve=>{timer=setTimeout(()=>{expired=true;resolve(outcome(started?"unconfirmed":"not_sent"));},sendTimeoutMs);});
            try{return await Promise.race([delivery,deadline]);}
            finally{clearTimeout(timer);}
    }
    return Object.freeze({
        propose(ctx,request){
            const owner=authorize(ctx);prune();
            const approved=validate(request,{now});
            if(approved.operation.startsWith("cody_"))throw Error("direct_delivery_required");
            if(recent.has(owner))throw Error("busy_cooldown");
            if([...pending.values()].some(p=>p.owner===owner))throw Error("busy_pending_delivery");
            if(active||pending.size>=MAX_PENDING||recent.size>=MAX_RECENT)throw Error("busy");
            const id=crypto.randomBytes(16).toString("hex"),expiresAt=now()+TTL;
            pending.set(id,{owner,origin:ctx.message.key.id,approved,expiresAt});
            return {id,expiresAt,operation:approved.operation,preview:structuredClone(approved.content)};
        },
        async confirm(ctx,id){
            const owner=authorize(ctx);prune();
            if(typeof id!=="string"||!/^[a-f0-9]{32}$/.test(id)||ctx.text!=="confirmar envio "+id)throw Error("invalid_confirmation");
            const p=pending.get(id);
            if(!p||p.owner!==owner||p.origin===ctx.message.key.id)throw Error("invalid_confirmation");
            if(active||recent.has(owner)||recent.size>=MAX_RECENT)throw Error("busy");
            if(typeof ctx.sock?.sendMessage!=="function")throw Error("bridge_unavailable");
            pending.delete(id);
            return submit(ctx,owner,p);
        },
        async sendDirect(ctx,request){
            const owner=authorize(ctx);prune();
            if(!(directPrivateDelivery===true&&ctx.isGroup===false&&ctx.sender===ctx.chat)&&!(directGroupDelivery===true&&ctx.isGroup===true&&ctx.message.key.participant===ctx.sender))throw Error("direct_delivery_forbidden");
            const event=JSON.stringify([owner,ctx.message.key.id]);
            if(seenDirect.has(event))return {status:"duplicate"};
            if(recent.has(owner))throw Error("busy_cooldown");
            if([...pending.values()].some(p=>p.owner===owner))throw Error("busy_pending_delivery");
            if(active||recent.size>=MAX_RECENT||seenDirect.size>=256)throw Error("busy");
            if(typeof ctx.sock?.sendMessage!=="function")throw Error("bridge_unavailable");
            const approved=validate(request,{now});
            seenDirect.set(event,{expiresAt:now()+600000});
            return submit(ctx,owner,{approved,expiresAt:now()+TTL});
        },
        cancel(ctx,id){
            const owner=authorize(ctx);prune();const p=pending.get(id);
            if(!p||p.owner!==owner)return false;
            pending.delete(id);return true;
        }
    });
}
module.exports={createBridge,validate};
