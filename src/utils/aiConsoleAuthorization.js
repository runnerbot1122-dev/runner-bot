"use strict";
const USER=/^[0-9]+(?::[0-9]+)?@(s\.whatsapp\.net|c\.us|lid)$/;
const GROUP=/^[0-9]+(?:-[0-9]+)?@g\.us$/;
// Authorize from the originating address only. Alternate identities must not
// independently grant ownership; the permission resolver may map a LID via metadata.
async function authorizeConsole(ctx,resolvePermissions){
    const key=ctx?.message?.key;
    if(!key||key.fromMe!==false||key.remoteJid!==ctx.chat||typeof key.id!=="string"||!key.id||typeof resolvePermissions!=="function")return null;
    if(ctx.isGroup!==true&&ctx.isGroup!==false)return null;
    const sender=ctx.isGroup?key.participant:key.remoteJid;
    if(typeof sender!=="string"||!USER.test(sender)||ctx.isGroup&&!GROUP.test(ctx.chat)||!ctx.isGroup&&!/^[0-9]+@(s\.whatsapp\.net|lid)$/.test(ctx.chat))return null;
    try{
        const permissions=await resolvePermissions(ctx.sock,ctx.chat,sender,[]);
        if(permissions?.owner!==true)return null;
        return {...ctx,sender,isOwner:true,isMaster:permissions.master===true,isAdmin:permissions.admin===true,level:permissions.level};
    }catch{return null;}
}
module.exports={authorizeConsole};
