"use strict";
const {proto,generateWAMessageFromContent,prepareWAMessageMedia}=require("@whiskeysockets/baileys");
const fonteNYX=require("../../utils/fonteNYX");
const sendNYX=require("../../utils/sendNYX");
const {flow}=require("../../utils/runnerMediaFlow");
const {prepareCoverHeader,loadVideoCover}=require("../../utils/runnerMediaCover");
const LABEL={document:"「🩸」ᴅᴏᴄᴜᴍᴇɴᴛᴏ",audio:"「🩸」ᴀᴜᴅɪᴏ",video:"「🩸」ᴠíᴅᴇᴏ"};
function criarBizNode(){
 return {tag:"biz",attrs:{actual_actors:"2",host_storage:"2",privacy_mode_ts:(Math.floor(Date.now()/1000)-77980457).toString()},content:[
 {tag:"interactive",attrs:{type:"native_flow",v:"1"},content:[{tag:"native_flow",attrs:{v:"9",name:"mixed"}}]},
 {tag:"quality_control",attrs:{source_type:"third_party"}}]};
}
async function render(ctx,track,types,token,count){
 const seconds=track.duration_ms==null?null:Math.round(track.duration_ms/1000);
 const duration=seconds===null?"N/A":Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
 const text=fonteNYX("🎵 *RUNNER MEDIA ENGINE*\n\n📄 *Título:* "+track.title+"\n👤 *Autor:* "+track.artist+"\n⏱️ *Duração:* "+duration+"\n📁 *"+(track.videoLink||track.externalLink?"YouTube":"Biblioteca autorizada")+"*\n"+(count>1?"Outras faixas encontradas: "+(count-1)+". Refine a pesquisa para selecioná-las.\n":"")+"\nEscolha uma opção:");
 const buttons=types.map(type=>proto.Message.InteractiveMessage.NativeFlowMessage.NativeFlowButton.create({name:"quick_reply",buttonParamsJson:JSON.stringify({display_text:LABEL[type],id:"play_"+type+"|"+token})}));
 const header=await prepareCoverHeader({trackId:track.id,load:()=>loadVideoCover(track.videoLink||track.externalLink),upload:ctx.sock.waUploadToServer,prepareMedia:prepareWAMessageMedia,createHeader:value=>proto.Message.InteractiveMessage.Header.create(value)});
 const interactiveMessage=proto.Message.InteractiveMessage.create({
 ...(header?{header}:{}),
 body:proto.Message.InteractiveMessage.Body.create({text}),
 footer:proto.Message.InteractiveMessage.Footer.create({text:fonteNYX("ᴇᴢ ᴅᴇᴠ")}),
 nativeFlowMessage:proto.Message.InteractiveMessage.NativeFlowMessage.create({buttons,messageParamsJson:"",messageVersion:1})
 });
 const msg=generateWAMessageFromContent(ctx.chat,{viewOnceMessage:{message:{messageContextInfo:{deviceListMetadata:{},deviceListMetadataVersion:2},interactiveMessage}}},{userJid:ctx.sock.user.id,quoted:ctx.message});
 const additionalNodes=[criarBizNode()];
 if(!ctx.chat.endsWith("@g.us"))additionalNodes.unshift({tag:"bot",attrs:{biz_bot:"1"}});
 sendNYX.attachNewsletterContext(msg.message);
 await ctx.sock.relayMessage(ctx.chat,msg.message,{messageId:msg.key.id,additionalNodes});
}
async function renderPreview(ctx,track,caption){
 const image=await loadVideoCover(track.link);
 if(!image)return false;
 await sendNYX.sendCommandReply(ctx,{image,caption});
 return true;
}
module.exports={name:["play","ytplay","playmusic"],description:"Pesquisa na biblioteca autorizada do Runner Media Engine",execute:ctx=>flow.search(ctx,render,renderPreview)};
