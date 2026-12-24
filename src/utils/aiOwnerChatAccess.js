"use strict";
// Context must originate from the trusted WhatsApp handler, not model arguments.
const {allowed:privateOwner}=require("./aiDeveloperInspector");
const USER=/^[0-9]+(?::[0-9]+)?@(s\.whatsapp\.net|c\.us|lid)$/;
const GROUP=/^[0-9]+(?:-[0-9]+)?@g\.us$/;
function allowedOwnerChat(ctx){
    if(privateOwner(ctx))return true;
    const key=ctx?.message?.key;
    if(ctx?.isOwner!==true||ctx.isGroup!==true||typeof ctx.chat!=="string"||!GROUP.test(ctx.chat)||key?.remoteJid!==ctx.chat||key.fromMe!==false)return false;
    if(typeof ctx.sender!=="string"||!USER.test(ctx.sender)||typeof key.participant!=="string"||!USER.test(key.participant))return false;
    return ctx.sender===key.participant||(typeof key.participantAlt==="string"&&USER.test(key.participantAlt)&&ctx.sender===key.participantAlt);
}
module.exports={allowedOwnerChat};
