"use strict";
// A narrow, reviewed menu adapter. Generated drafts never receive the real socket in the sandbox.
const {validateMenu}=require("./aiCommandTest");
const NAME=/^[a-z][a-z0-9_-]{0,39}$/;
function parseMenuAction(id){
    if(typeof id!=="string"||id.length>100)return null;
    const m=/^draft_menu\|([a-z][a-z0-9_-]{0,39})\|([a-z][a-z0-9_-]{0,39})$/.exec(id);
    return m?{command:m[1],action:m[2]}:null;
}
function parsePreviewAction(id){
    if(typeof id!=="string"||id.length>100)return null;
    const m=/^draft_preview\|([a-f0-9]{32})\|([a-z][a-z0-9_-]{0,39})$/.exec(id);
    return m?{token:m[1],action:m[2]}:null;
}
function menuContent(command,input,{previewToken}={}){
    if(previewToken!==undefined&&!/^[a-f0-9]{32}$/.test(previewToken))throw Error("invalid_menu_token");
    if(typeof command!=="string"||!NAME.test(command))throw Error("invalid_menu_command");
    const menu=validateMenu(input);
    const id=value=>previewToken?"draft_preview|"+previewToken+"|"+value:"draft_menu|"+command+"|"+value;
    const buttons=menu.rows
        ?[{name:"single_select",buttonParamsJson:JSON.stringify({title:menu.buttonText,sections:[{title:"Opções",rows:menu.rows.map(row=>({id:id(row.id),title:row.label,description:row.description}))}]})}]
        :menu.buttons.map(b=>({name:"quick_reply",buttonParamsJson:JSON.stringify({display_text:b.label,id:id(b.id)})}));
    return {viewOnceMessage:{message:{
        messageContextInfo:{deviceListMetadata:{},deviceListMetadataVersion:2},
        interactiveMessage:{
            body:{text:menu.text},
            nativeFlowMessage:{buttons,messageParamsJson:"",messageVersion:1}
        }
    }}};
}
function verifyMenuWire(content,codec){
    if(typeof codec?.fromObject!=="function"||typeof codec.encode!=="function"||typeof codec.decode!=="function")throw Error("menu_codec_unavailable");
    const decoded=codec.decode(codec.encode(codec.fromObject(content)).finish());
    const want=content.viewOnceMessage.message.interactiveMessage;
    const got=decoded.viewOnceMessage?.message?.interactiveMessage;
    if(got?.body?.text!==want.body.text||got?.nativeFlowMessage?.buttons?.length!==want.nativeFlowMessage.buttons.length)throw Error("menu_codec_unavailable");
    for(let i=0;i<want.nativeFlowMessage.buttons.length;i++){
        const a=want.nativeFlowMessage.buttons[i],b=got.nativeFlowMessage.buttons[i];
        if(b.name!==a.name||b.buttonParamsJson!==a.buttonParamsJson)throw Error("menu_codec_unavailable");
    }
    return decoded;
}
async function sendDraftMenu(ctx,input,{baileys,previewToken}={}){
    const lib=baileys||require("@whiskeysockets/baileys");
    if(typeof ctx?.chat!=="string"||typeof ctx?.sock?.relayMessage!=="function"||typeof ctx.sock.user?.id!=="string"||typeof lib.generateWAMessageFromContent!=="function")throw Error("menu_runtime_unavailable");
    const content=menuContent(ctx.command,input,{previewToken});
    verifyMenuWire(content,lib.proto?.Message);
    const m=lib.generateWAMessageFromContent(ctx.chat,content,{userJid:ctx.sock.user.id});
    if(typeof m?.key?.id!=="string"||!m.message)throw Error("menu_runtime_unavailable");
    verifyMenuWire(m.message,lib.proto?.Message);
    const additionalNodes=[{tag:"biz",attrs:{},content:[{tag:"interactive",attrs:{type:"native_flow",v:"1"},content:[{tag:"native_flow",attrs:{v:"9",name:"mixed"}}]}]}];
    await ctx.sock.relayMessage(ctx.chat,m.message,{messageId:m.key.id,additionalNodes});
}
module.exports={parseMenuAction,parsePreviewAction,menuContent,verifyMenuWire,sendDraftMenu};
