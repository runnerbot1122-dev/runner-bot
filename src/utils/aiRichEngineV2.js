"use strict";
// Experimental hybrid representation: only Runner's own table model and SDK.
// No impersonation, verification artifacts, edit replay or client-support claim.
const {randomUUID}=require("node:crypto");
const {validateTable,buildNativeTableCandidate,textFallback}=require("./aiRichTable");
const {unifiedModel}=require("./aiNativeTableTransport");
const {supportsRichCodec}=require("./aiPollSdkVersion");
const {validateChannelContext,withChannel,getChannelContext}=require("./responseChannelContext");
const {createRichPilot}=require("./aiRichNativePilot");
const {isDeepStrictEqual}=require("node:util");
const fixture=()=>({title:"Runner — tabela V2",headers:["Recurso","Estado"],rows:[["Gráficos","Disponível"],["Edição","Disponível"],["Tabela","Experimental"]]});
const variants=["classic","unified","hybrid"];
const extract=m=>m?.botForwardedMessage?.message?.richResponseMessage;
function buildModel(input,id=randomUUID()){
 const t=validateTable(input);
 if(t.headers.some((_,i)=>!Object.hasOwn(t.headers,i))||Object.keys(t.headers).length!==t.headers.length||Object.keys(t.rows).length!==t.rows.length||t.rows.some(r=>Object.keys(r).length!==r.length))throw Error("sparse_table");
 return unifiedModel(t,id);
}
function prepare(input,{baileys=require("@whiskeysockets/baileys"),chat="10000000000@s.whatsapp.net",userJid="10000000001@s.whatsapp.net",channel=null,variant="hybrid",responseId=randomUUID()}={}){
 if(!supportsRichCodec(baileys)||![...variants,"classic3"].includes(variant))throw Error("unsupported_transport");
 if(!/^\d+(?:-\d+)?@g\.us$|^\d+@(s\.whatsapp\.net|lid)$/.test(chat)||!/^\d+(?::\d+)?@(s\.whatsapp\.net|lid)$/.test(userJid))throw Error("invalid_context");
 const codec=baileys.proto.Message,model=buildModel(input,responseId);
 const rich={messageType:1};
 const wantUnified=variant==="unified"||variant==="hybrid";
 const wantClassic=variant!=="unified";
 const data=Buffer.from(JSON.stringify(model),"utf8");
 if(data.length>24000)throw Error("table_size_limit");
 if(wantUnified)rich.unifiedResponse={data};
 if(wantClassic)rich.submessages=extract(buildNativeTableCandidate(input,codec)).submessages;
 if(variant==="classic3")rich.submessages=[{messageType:2,messageText:validateTable(input).title},...rich.submessages,{messageType:2,messageText:"Runner — teste de compatibilidade"}];
 const branding=validateChannelContext(channel);
 const body={botForwardedMessage:{message:{richResponseMessage:withChannel(rich,branding)}}};
 const normalized=codec.decode(codec.encode(codec.fromObject(body)).finish());
 const r=extract(normalized);
 if(r?.messageType!==1)throw Error("rich_codec_loss");
 if(wantUnified&&!Buffer.from(r.unifiedResponse?.data||[]).equals(data))throw Error("rich_codec_loss");
 if(!wantUnified&&r.unifiedResponse?.data?.length)throw Error("unexpected_unified");
 if(wantClassic&&!isDeepStrictEqual(codec.toObject({richResponseMessage:codec.fromObject({richResponseMessage:{submessages:r.submessages}}).richResponseMessage}),codec.toObject({richResponseMessage:codec.fromObject({richResponseMessage:{submessages:rich.submessages}}).richResponseMessage})))throw Error("classic_codec_loss");
 if(!wantClassic&&r.submessages?.length)throw Error("unexpected_classic");
 const info=r.contextInfo?.forwardedNewsletterMessageInfo;
 if(branding&&(info?.newsletterJid!==branding.forwardedNewsletterMessageInfo.newsletterJid||Number(info.serverMessageId)!==branding.forwardedNewsletterMessageInfo.serverMessageId||info.newsletterName!==branding.forwardedNewsletterMessageInfo.newsletterName))throw Error("channel_codec_loss");
 if(!branding&&info)throw Error("unexpected_channel");
 const message=baileys.generateWAMessageFromContent(chat,normalized,{userJid});
 if(message?.key?.remoteJid!==chat||message.key.fromMe!==true||!message.key.id)throw Error("invalid_message_key");
 const wire=Buffer.from(baileys.encodeWAMessage(message.message)),pad=wire.at(-1);
 if(!(pad>=1&&pad<=16)||!wire.subarray(-pad).every(x=>x===pad))throw Error("invalid_wire_padding");
 const final=extract(codec.decode(wire.subarray(0,-pad)));
 if(!final||!isDeepStrictEqual(codec.toObject({richResponseMessage:r}),codec.toObject({richResponseMessage:final})))throw Error("wire_codec_loss");
 return {message,bytes:wire.length,channel:Boolean(branding),variant};
}
function matrix(input,options={}){
 return variants.map(variant=>{
  try{const p=prepare(input,{...options,variant});return {variant,status:"encoded",bytes:p.bytes,channel:p.channel};}
  catch{return {variant,status:"codec_not_verified"};}
 });
}
const runClassic3=createRichPilot({prepare:options=>prepare(fixture(),{...options,variant:"classic3"})});
const runV2=createRichPilot({prepare:options=>prepare(fixture(),options)});
async function sendFallback(ctx,input){
 const text=textFallback(input);
 await ctx.sock.sendMessage(ctx.chat,withChannel({text},getChannelContext()),{quoted:ctx.message});
 return {status:"text"};
}
module.exports={fixture,buildModel,prepare,matrix,runV2,runClassic3,sendFallback};
