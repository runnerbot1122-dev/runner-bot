"use strict";
// Native-only experiments for the reviewed official SDK. No image, fake
// sender attribution, rich edit, third-party fork or automatic retransmission.
const {randomUUID}=require("node:crypto");
const {validateTable,buildNativeTableCandidate}=require("./aiRichTable");
const {supportsRichCodec}=require("./aiPollSdkVersion");
function unifiedModel(input,responseId){
    const table=validateTable(input);
    if(typeof responseId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(responseId))throw Error("invalid_response_id");
    const section=primitive=>({view_model:{primitive,__typename:"GenAISingleLayoutViewModel"}});
    return {response_id:responseId,sections:[
        section({text:table.title,__typename:"GenAIMarkdownTextUXPrimitive"}),
        section({rows:[{is_header:true,cells:table.headers},...table.rows.map(cells=>({is_header:false,cells}))],__typename:"GenATableUXPrimitive"})
    ]};
}
function buildUnifiedTable(input,codec,{responseId=randomUUID()}={}){
    const model=unifiedModel(input,responseId);
    const data=Buffer.from(JSON.stringify(model),"utf8");
    if(data.length>24000)throw Error("table_size_limit");
    const result=codec.decode(codec.encode(codec.fromObject({botForwardedMessage:{message:{richResponseMessage:{messageType:1,unifiedResponse:{data}}}}})).finish());
    const rich=result.botForwardedMessage?.message?.richResponseMessage;
    if(rich?.messageType!==1||!rich.unifiedResponse?.data||!Buffer.from(rich.unifiedResponse.data).equals(data)||rich.submessages?.length)throw Error("native_table_codec_unavailable");
    return result;
}
function prepareNativeTable(input,{baileys,variant="classic",chat,userJid}={}){
    if(!supportsRichCodec(baileys))throw Error("native_table_codec_unavailable");
    if(!["classic","unified"].includes(variant)||typeof chat!=="string"||!(/^[0-9]+@(?:s\.whatsapp\.net|lid)$/.test(chat)||/^[0-9]+(?:-[0-9]+)?@g\.us$/.test(chat))||typeof userJid!=="string"||!/^\d+(?::\d+)?@(?:s\.whatsapp\.net|lid)$/.test(userJid))throw Error("invalid_native_table_context");
    const codec=baileys.proto.Message;
    const body=variant==="classic"?buildNativeTableCandidate(input,codec):buildUnifiedTable(input,codec);
    const msg=baileys.generateWAMessageFromContent(chat,body,{userJid});
    if(!msg?.message||msg.key?.remoteJid!==chat||msg.key?.fromMe!==true||typeof msg.key.id!=="string"||!msg.key.id)throw Error("native_table_generation_failed");
    const padded=Buffer.from(baileys.encodeWAMessage(msg.message)),padding=padded.at(-1);
    if(padding<1||padding>16||!padded.subarray(-padding).every(x=>x===padding))throw Error("native_table_serialization_failed");
    const before=body.botForwardedMessage.message.richResponseMessage;
    const after=codec.decode(padded.subarray(0,-padding)).botForwardedMessage?.message?.richResponseMessage;
    if(!after||JSON.stringify(codec.toObject({richResponseMessage:before}))!==JSON.stringify(codec.toObject({richResponseMessage:after})))throw Error("native_table_serialization_failed");
    return msg;
}
// Deliberate owner-triggered test; authorization is checked by the command before
// entering this adapter. Relay success is submission, not rendering proof.
async function submitNativeTable(ctx,input,{variant,baileys=require("@whiskeysockets/baileys")}={}){
    const {authorizeNativeTable}=require("./aiNativeTableAuthorization");
    if(!authorizeNativeTable(ctx)||typeof ctx.sock?.relayMessage!=="function")throw Error("forbidden");
    const message=prepareNativeTable(input,{baileys,variant,chat:ctx.chat,userJid:ctx.sock.user?.id});
    if(!authorizeNativeTable(ctx))throw Error("forbidden");
    await ctx.sock.relayMessage(ctx.chat,message.message,{messageId:message.key.id});
    return {status:"submitted_unverified",variant};
}
module.exports={unifiedModel,buildUnifiedTable,prepareNativeTable,submitNativeTable};
