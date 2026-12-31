"use strict";
const {ordinary,contextNode}=require("./aiOrdinaryContext");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {normalizeResult}=require("./aiConsoleResult");
const FIELDS=new Set(["m.quoted","m.quoted.text","m.quoted.mtype","m.chat","m.sender"]);
function parseInspection(text){
    if(typeof text!=="string"||text.length>80)return null;
    const match=/^\$[ \t]*(m\.(?:quoted(?:\.(?:text|mtype))?|chat|sender))[ \t]*$/u.exec(text);
    return match&&FIELDS.has(match[1])?match[1]:null;
}
function quotedView(ctx){
    const info=contextNode(ctx.message?.message,{textOnly:true});
    const q=info?.quotedMessage;
    if(!ordinary(q)||info.remoteJid&&info.remoteJid!==ctx.chat)return null;
    const types=["conversation","extendedTextMessage","imageMessage","videoMessage","audioMessage","documentMessage","stickerMessage"];
    const found=types.filter(type=>Object.hasOwn(q,type)&&q[type]!=null);
    if(found.length!==1)return null;
    const mtype=found[0],node=q[mtype];
    if(node?.viewOnce===true||node?.contextInfo?.expiration||node?.contextInfo?.ephemeralSettingTimestamp)return null;
    const text=mtype==="conversation"?node:node?.text??node?.caption??"";
    return {mtype,text:typeof text==="string"?text.slice(0,2400):"",hasMedia:!["conversation","extendedTextMessage"].includes(mtype)};
}
function inspectExpression(ctx,field,{now=Date.now}={}){
    if(!allowedOwnerChat(ctx)||!(ctx.isGroup===false&&ctx.sender===ctx.chat||ctx.isGroup===true&&ctx.sender===ctx.message.key.participant)||!FIELDS.has(field))return "Inspeção disponível somente ao dono autenticado.";
    const started=now();
    let value;
    if(field==="m.chat")value=ctx.chat;
    else if(field==="m.sender")value=ctx.sender;
    else{
        const q=quotedView(ctx);
        if(!q)return "Responda a uma mensagem comum para usar $m.quoted.";
        value=field==="m.quoted"?q:field==="m.quoted.text"?q.text:q.mtype;
    }
    const raw=typeof value==="string"?value:JSON.stringify(value,null,2);
    const output=normalizeResult({status:"passed",exitCode:0,output:raw}).output.replace(/\x60/g,"\\u0060");
    return "*Resultado* _("+Math.max(0,now()-started)+"ms)_\n\x60\x60\x60\n"+(output||"(sem texto)")+"\n\x60\x60\x60";
}
module.exports={parseInspection,inspectExpression};
