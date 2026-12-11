"use strict";
// Native WhatsApp table pilot. The original message is readable text; only
// that newly sent, bot-authored message can receive the rich edit.
const MAX_ROWS=36,MAX_COLS=5,MAX_BYTES=12000;
function clean(value,max){
    if(typeof value==="number"&&Number.isFinite(value))value=String(value);
    if(typeof value==="boolean")value=value?"Ativado":"Desativado";
    if(typeof value!=="string"||!value.trim()||Buffer.byteLength(value,"utf8")>max||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value))throw Error("invalid_table_cell");
    return value.trim();
}
function validateTable(input){
    if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==3||!["title","headers","rows"].every(k=>Object.hasOwn(input,k)))throw Error("invalid_table");
    if(!Array.isArray(input.headers)||input.headers.length<2||input.headers.length>MAX_COLS||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>MAX_ROWS)throw Error("invalid_table_dimensions");
    const title=clean(input.title,120),headers=input.headers.map(v=>clean(v,80));
    const rows=input.rows.map(row=>{
        if(!Array.isArray(row)||row.length!==headers.length)throw Error("invalid_table_dimensions");
        return row.map(v=>clean(v,240));
    });
    if(Buffer.byteLength(JSON.stringify({title,headers,rows}),"utf8")>MAX_BYTES)throw Error("table_size_limit");
    return {title,headers,rows};
}
function buildTable(input){
    const t=validateTable(input);
    return {richResponseMessage:{messageType:1,submessages:[
        {messageType:2,messageText:t.title},
        {messageType:4,tableMetadata:{rows:[{items:t.headers,isHeading:true},...t.rows.map(items=>({items,isHeading:false}))]}}
    ]}};
}
function verifyTable(content,input,codec){
    const expected=buildTable(input).richResponseMessage;
    const decoded=codec.decode(codec.encode(codec.fromObject(content)).finish());
    const actual=decoded.richResponseMessage;
    if(actual?.messageType!==1||actual.submessages?.length!==2||actual.submessages[0].messageType!==2||actual.submessages[0].messageText!==expected.submessages[0].messageText||actual.submessages[1].messageType!==4)throw Error("table_codec_unavailable");
    const want=expected.submessages[1].tableMetadata.rows,got=actual.submessages[1].tableMetadata?.rows;
    if(!got||got.length!==want.length)throw Error("table_codec_unavailable");
    for(let i=0;i<want.length;i++){
        if(Boolean(got[i].isHeading)!==want[i].isHeading||JSON.stringify(got[i].items)!==JSON.stringify(want[i].items))throw Error("table_codec_unavailable");
    }
    return decoded;
}
function textFallback(input){
    const t=validateTable(input);
    return t.title+"\n\n"+t.headers.join(" | ")+"\n"+t.rows.map(row=>row.join(" | ")).join("\n");
}
function ownKey(key,chat){
    return key?.fromMe===true&&key.remoteJid===chat&&typeof key.id==="string"&&key.id.length>0&&key.id.length<=128;
}
async function sendRichTable(ctx,input,{baileys,log=code=>console.warn("[rich:table]",code)}={}){
    const spec=validateTable(input),fallback=textFallback(spec);
    if(typeof ctx?.chat!=="string"||typeof ctx.sock?.sendMessage!=="function")throw Error("table_runtime_unavailable");
    const lib=baileys||require("@whiskeysockets/baileys");
    const codec=lib.proto?.Message;
    let content;
    try{
        content=verifyTable(buildTable(spec),spec,codec);
        if(typeof lib.generateWAMessageFromContent!=="function"||typeof ctx.sock.relayMessage!=="function"||typeof ctx.sock.user?.id!=="string"||lib.proto.Message.ProtocolMessage.Type.MESSAGE_EDIT!==14)throw Error("table_runtime_unavailable");
    }catch{
        await ctx.sock.sendMessage(ctx.chat,{text:fallback},{quoted:ctx.message});
        log("preflight_fallback");
        return {format:"text"};
    }
    const initial=await ctx.sock.sendMessage(ctx.chat,{text:fallback},{quoted:ctx.message});
    if(!ownKey(initial?.key,ctx.chat)){log("missing_own_message_key");return {format:"text"};}
    try{
        const key={remoteJid:ctx.chat,fromMe:true,id:initial.key.id,...(typeof initial.key.participant==="string"?{participant:initial.key.participant}:{})};
        const edit={protocolMessage:{key,type:14,editedMessage:content,timestampMs:Date.now()}};
        const generated=lib.generateWAMessageFromContent(ctx.chat,edit,{userJid:ctx.sock.user.id});
        const decoded=codec.decode(codec.encode(codec.fromObject(generated.message)).finish());
        const p=decoded.protocolMessage;
        if(p?.type!==14||!ownKey(p.key,ctx.chat)||p.key.id!==key.id||!p.editedMessage||!ownKey(generated.key,ctx.chat)||generated.key.id===key.id)throw Error("table_edit_invalid");
        verifyTable(p.editedMessage,spec,codec);
        await ctx.sock.relayMessage(ctx.chat,generated.message,{messageId:generated.key.id,additionalAttributes:{edit:"1"}});
        return {format:"native_edit_sent"};
    }catch{
        // Original readable text remains available, so do not send a duplicate.
        log("rich_edit_unconfirmed");
        return {format:"text"};
    }
}
module.exports={validateTable,buildTable,verifyTable,textFallback,sendRichTable};
