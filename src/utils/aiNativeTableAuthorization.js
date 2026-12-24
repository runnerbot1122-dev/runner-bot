"use strict";
// Reuse the owner authorization established by the command handler.
// This adapter never grants ownership from a user-provided alternate JID.
const USER=/^\d+(?::\d+)?@(s\.whatsapp\.net|c\.us|lid)$/;
const DIRECT=/^\d+@(s\.whatsapp\.net|lid)$/;
const GROUP=/^\d+(?:-\d+)?@g\.us$/;
function authorizeNativeTable(ctx){
    const key=ctx?.message?.key;
    if(ctx?.isOwner!==true||!key||key.fromMe!==false||typeof key.id!=="string"||!key.id||key.remoteJid!==ctx.chat||typeof ctx.sender!=="string"||!USER.test(ctx.sender))return false;
    if(ctx.isGroup===true)return GROUP.test(ctx.chat)&&typeof key.participant==="string"&&USER.test(key.participant);
    return ctx.isGroup===false&&DIRECT.test(ctx.chat);
}
module.exports={authorizeNativeTable};
