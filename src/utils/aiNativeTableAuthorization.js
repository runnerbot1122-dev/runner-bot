"use strict";
// Authenticate a private table request using the transport address and the
// SDK's verified local PN/LID mapping, not arbitrary alternate message fields.
const {allowed}=require("./aiDeveloperInspector");
const {isOwner}=require("./permissions");
const PN=/^\d+@s\.whatsapp\.net$/,LID=/^\d+@lid$/;
async function authorizeNativeTable(ctx){
    if(!allowed(ctx)||typeof ctx.message.key.id!=="string"||!ctx.message.key.id)return false;
    const chat=ctx.chat,sender=ctx.sender;
    if(sender===chat&&isOwner(chat))return true;
    if(!LID.test(chat)||!PN.test(sender)||!isOwner(sender))return false;
    const mapping=ctx.sock?.signalRepository?.lidMapping;
    if(typeof mapping?.getPNForLID!=="function"||typeof mapping?.getLIDForPN!=="function")return false;
    try{
        // No lookup of arbitrary numbers over the network.
        const pn=await mapping.getPNForLID(chat);
        if(pn!==sender)return false;
        return await mapping.getLIDForPN(pn,{useUSync:false})===chat;
    }catch{return false;}
}
module.exports={authorizeNativeTable};
