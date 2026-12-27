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
function menuContent(command,input,{previewToken,richToken,media}={}){
    if(richToken!==undefined&&(!/^[a-f0-9]{32}$/.test(richToken)||previewToken!==undefined||command!=="richhelp"))throw Error("invalid_menu_token");
    if(previewToken!==undefined&&!/^[a-f0-9]{32}$/.test(previewToken))throw Error("invalid_menu_token");
    if(typeof command!=="string"||!NAME.test(command))throw Error("invalid_menu_command");
    const menu=validateMenu(input);
    const id=value=>richToken?"rich_menu|"+richToken+"|"+value:previewToken?"draft_preview|"+previewToken+"|"+value:"draft_menu|"+command+"|"+value;
    const buttons=menu.rows
        ?[{name:"single_select",buttonParamsJson:JSON.stringify({title:menu.buttonText,sections:[{title:"Opções",highlight_label:"Opções",rows:menu.rows.map(row=>({id:id(row.id),title:row.label,description:row.description}))}]})}]
        :menu.buttons.map(b=>({name:"quick_reply",buttonParamsJson:JSON.stringify({display_text:b.label,id:id(b.id)})}));
    if(menu.rows)return require("./sendMenuReferencia.funcionando").carouselContent({button:buttons[0],media,body:menu.text,footer:menu.text});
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
    const outerWant=content.interactiveMessage,outerGot=decoded.interactiveMessage;
    const carousel=Boolean(outerWant?.carouselMessage);
    if(carousel&&(outerGot?.body?.text!==outerWant.body?.text||outerWant.carouselMessage.cards.length!==1||outerGot?.carouselMessage?.cards?.length!==1))throw Error("menu_codec_unavailable");
    const want=carousel?outerWant.carouselMessage.cards[0]:content.viewOnceMessage?.message?.interactiveMessage;
    const got=carousel?outerGot.carouselMessage.cards[0]:decoded.viewOnceMessage?.message?.interactiveMessage;
    if(carousel&&(!want.header?.imageMessage||got?.header?.hasMediaAttachment!==true||!got.header.imageMessage||got.header.imageMessage.url!==want.header.imageMessage.url||got.header.imageMessage.directPath!==want.header.imageMessage.directPath||got.footer?.text!==want.footer?.text))throw Error("menu_codec_unavailable");
    if(!want||!got||got.body?.text!==want.body?.text||got.nativeFlowMessage?.buttons?.length!==want.nativeFlowMessage.buttons.length)throw Error("menu_codec_unavailable");
    for(let i=0;i<want.nativeFlowMessage.buttons.length;i++){
        const a=want.nativeFlowMessage.buttons[i],b=got.nativeFlowMessage.buttons[i];
        if(b.name!==a.name||b.buttonParamsJson!==a.buttonParamsJson)throw Error("menu_codec_unavailable");
    }
    return decoded;
}
async function sendDraftMenu(ctx,input,{baileys,previewToken,richToken,prepareListMedia}={}){
    const lib=baileys||require("@whiskeysockets/baileys");
    if(typeof ctx?.chat!=="string"||typeof ctx?.sock?.relayMessage!=="function"||typeof ctx.sock.user?.id!=="string"||typeof lib.generateWAMessageFromContent!=="function")throw Error("menu_runtime_unavailable");
    const menu=validateMenu(input);
    const reference=menu.rows?require("./sendMenuReferencia.funcionando"):null;
    const media=reference?await (prepareListMedia||reference.prepareListMedia)(ctx):undefined;
    const content=menuContent(ctx.command,menu,{previewToken,richToken,media});
    verifyMenuWire(content,lib.proto?.Message);
    const m=lib.generateWAMessageFromContent(ctx.chat,content,{userJid:ctx.sock.user.id});
    if(typeof m?.key?.id!=="string"||!m.message)throw Error("menu_runtime_unavailable");
    verifyMenuWire(m.message,lib.proto?.Message);
    const additionalNodes=reference?reference.menuRelayNodes(ctx.chat):[{tag:"biz",attrs:{},content:[{tag:"interactive",attrs:{type:"native_flow",v:"1"},content:[{tag:"native_flow",attrs:{v:"9",name:"mixed"}}]}]}];
    try{await ctx.sock.relayMessage(ctx.chat,m.message,{messageId:m.key.id,additionalNodes});}
    catch(error){if(richToken)throw Object.assign(Error("Rich menu submission uncertain"),{code:"ai_reply_submission_uncertain"});throw error;}
    return {key:m.key};
}
module.exports={parseMenuAction,parsePreviewAction,menuContent,verifyMenuWire,sendDraftMenu};
