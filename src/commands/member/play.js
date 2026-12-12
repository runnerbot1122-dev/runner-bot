"use strict";
const sendNYX=require("../../utils/sendNYX");
const {flow}=require("../../utils/runnerMediaFlow");
const {loadVideoCover}=require("../../utils/runnerMediaCover");

async function renderPreview(ctx,track,caption){
 const image=await loadVideoCover(track.link);
 if(!image)return false;
 await sendNYX.sendCommandReply(ctx,{image,caption});
 return true;
}

async function execute(ctx){
 // No generated image, interactive menu or extra click for the MP3.
 return flow.search(ctx,async(_,track,types,token)=>{
   const link=track.videoLink||track.externalLink;
   const caption="🎵 "+track.title+(track.artist?" — "+track.artist:"")+(link?"\n🎼 YouTube":"");
   if(!types.includes("audio")){
     return ctx.replyNYX(caption+"\nÁudio indisponível para esta faixa.","bot");
   }
   try{
     const image=link?await loadVideoCover(link):null;
     if(image)await sendNYX.sendCommandReply(ctx,{image,caption});
     else await ctx.replyNYX(caption,"bot");
   }catch(error){
     // The optional cover must not prevent delivery of a distinct audio message.
     console.error("[PLAY PREVIEW]",error?.code||"SEND_FAILED");
   }
   return flow.choose({...ctx,args:["audio",token]},async(_sock,_chat,payload)=>sendNYX.sendCommandReply(ctx,payload));
 },renderPreview);
}
module.exports={name:["play","ytplay","playmusic"],description:"Pesquisa músicas e envia o áudio disponível",execute};
