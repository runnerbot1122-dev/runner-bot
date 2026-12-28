"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
const {buildContent,createGitplogMenuAdapter}=require("../../packages/runner-baileys/gitplog-menu");
const {getBotName}=require("./botNameStore");
async function localThumbnail(){
 const file=path.resolve(__dirname,"../../assets/menus/principal.jpg");
 const stat=await fs.stat(file);
 if(!stat.isFile()||stat.size>1024*1024)throw Error("menu_card_image_invalid");
 return require("sharp")(await fs.readFile(file),{limitInputPixels:16000000}).resize(192,192,{fit:"inside",withoutEnlargement:true}).jpeg({quality:76,progressive:false}).toBuffer();
}
async function sendMenuCard(ctx,{sdk,thumbnail=localThumbnail,botName=getBotName,gitplogVerified=false}={}){
 const name=String(botName()||"Bot").trim().slice(0,32);
 const input={title:name+" • Online",subtitle:"Selecione uma categoria",text:"╭━ MENU ━╮\nEscolha uma opção abaixo.",thumbnail:await thumbnail()};
 if(gitplogVerified){
  const adapter=createGitplogMenuAdapter(ctx.sock,{verified:true});
  if(!adapter.available)throw Error("gitplog_menu_unavailable");
  return adapter.send(ctx.chat,input);
 }
 const provider=sdk||require("@whiskeysockets/baileys");
 const content=buildContent(input,provider.proto);
 const message=provider.generateWAMessageFromContent(ctx.chat,content,{userJid:ctx.sock.user.id});
 if(!message?.key?.id||!message.message?.buttonsMessage)throw Error("menu_card_encode_failed");
 try{await ctx.sock.relayMessage(ctx.chat,message.message,{messageId:message.key.id});}
 catch{throw Object.assign(Error("menu_card_submission_uncertain"),{code:"ai_reply_submission_uncertain"});}
 return message;
}
module.exports={localThumbnail,sendMenuCard};
