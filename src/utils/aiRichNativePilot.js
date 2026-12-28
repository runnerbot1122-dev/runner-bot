"use strict";
// Independent extension of Runner's existing unified table model. Fixed demo only.
// No third-party SDK installation, forged AI identity, verification proof, or edit replay.
const {unifiedModel}=require("./aiNativeTableTransport");
const {sdkVersion}=require("./aiPollSdkVersion");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {getChannelContext,validateChannelContext,withChannel}=require("./responseChannelContext");
const {randomUUID}=require("node:crypto");
const fixture=()=>({title:"Comparação de recursos",headers:["Recurso","Estado"],rows:[["Gráficos","Disponível"],["Edição de texto","Disponível"],["Tabela nativa","Experimental"]]});
function candidateModel(responseId=randomUUID()){
 const input=fixture(),model=unifiedModel(input,responseId);
 const table=model.sections[1].view_model.primitive;
 table.title=input.title;
 for(const row of table.rows)row.markdown_cells=row.cells.map(text=>({text}));
 return model;
}
function extract(message){
 return message?.botForwardedMessage?.message?.richResponseMessage;
}
function prepareCandidate({baileys=require("@whiskeysockets/baileys"),chat="10000000000@s.whatsapp.net",userJid="10000000001@s.whatsapp.net",channel=null,version=sdkVersion}={}){
 if(!["7.2.1","1.1.1"].includes(version(baileys)))throw Error("unsupported_sdk");
 if(!/^\d+(?:-\d+)?@g\.us$|^\d+@(s\.whatsapp\.net|lid)$/.test(chat)||!/^\d+(?::\d+)?@(s\.whatsapp\.net|lid)$/.test(userJid))throw Error("invalid_context");
 const codec=baileys.proto.Message;
 const data=Buffer.from(JSON.stringify(candidateModel()),"utf8");
 const branding=validateChannelContext(channel);
 const rich=withChannel({messageType:1,unifiedResponse:{data}},branding);
 const envelope={botForwardedMessage:{message:{richResponseMessage:rich}}};
 const round=codec.decode(codec.encode(codec.fromObject(envelope)).finish());
 function verify(message){
  const r=extract(message);
  if(r?.messageType!==1||!r.unifiedResponse?.data||!Buffer.from(r.unifiedResponse.data).equals(data))throw Error("rich_codec_loss");
  if(branding){
   const got=r.contextInfo?.forwardedNewsletterMessageInfo,want=branding.forwardedNewsletterMessageInfo;
   if(got?.newsletterJid!==want.newsletterJid||Number(got.serverMessageId)!==want.serverMessageId||got.newsletterName!==want.newsletterName)throw Error("channel_codec_loss");
  }else if(r.contextInfo?.forwardedNewsletterMessageInfo)throw Error("unexpected_channel_context");
 }
 verify(round);
 const msg=baileys.generateWAMessageFromContent(chat,round,{userJid});
 if(msg?.key?.remoteJid!==chat||msg.key.fromMe!==true||typeof msg.key.id!=="string"||!msg.key.id)throw Error("invalid_message_key");
 const wire=Buffer.from(baileys.encodeWAMessage(msg.message)),pad=wire.at(-1);
 if(!(pad>=1&&pad<=16)||!wire.subarray(-pad).every(b=>b===pad))throw Error("invalid_wire_padding");
 verify(codec.decode(wire.subarray(0,-pad)));
 return {message:msg,bytes:wire.length,channel:Boolean(branding)};
}
function createRichPilot({prepare=prepareCandidate,authorize=allowedOwnerChat,channel=getChannelContext,log=code=>console.log("[RICH-PILOT] "+code)}={}){
 let active=false;
 return async(ctx,mode)=>{
  if(!authorize(ctx)||ctx.isInternal||ctx.aiToolCall===true||!ctx.message?.key?.id)return {ok:false,code:"forbidden"};
  if(!["codec","enviar","semcanal"].includes(mode))return {ok:false,code:"invalid_mode"};
  if(active)return {ok:false,code:"busy"};
  active=true;
  try{
   const branding=mode==="semcanal"?null:channel();let candidate;
   try{
    candidate=prepare({chat:ctx.chat,userJid:ctx.sock.user?.id,channel:branding});
   }catch{
    log("CODEC_NOT_VERIFIED");return {ok:false,code:"codec_not_verified"};
   }
   log("CODEC_VERIFIED");
   if(mode==="codec")return {ok:true,status:"encoded",bytes:candidate.bytes,channel:candidate.channel};
   if(typeof ctx.sock.relayMessage!=="function")return {ok:false,code:"relay_unavailable"};
   try{await ctx.sock.relayMessage(ctx.chat,candidate.message.message,{messageId:candidate.message.key.id});}
   catch{log("SUBMISSION_UNCERTAIN");return {ok:false,code:"submission_uncertain"};}
   log("SUBMITTED_UNVERIFIED");return {ok:true,status:"submitted_unverified"};
  }finally{active=false;}
 };
}
module.exports={candidateModel,prepareCandidate,createRichPilot,runRichPilot:createRichPilot()};
