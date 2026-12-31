"use strict";
const fs=require("node:fs/promises"),path=require("node:path");
const {buildContent,buildImageContent,buildQuickCard,verifyQuickCard,createGitplogMenuAdapter}=require("../../packages/runner-baileys/gitplog-menu");
const {getBotName}=require("./botNameStore");
const {exactGitplogFactory}=require("./gitplogTablePilot");
function createMenuBindings({verifyFactory=exactGitplogFactory}={}){
 const bindings=new WeakMap();
 function bind({socket,factory}){
  if(!socket||typeof socket!=="object"||bindings.has(socket)||!verifyFactory(factory))return null;
  const adapter=createGitplogMenuAdapter(socket,{verified:true});
  if(!adapter.available)return null;
  const state={adapter,open:false,closed:false};
  bindings.set(socket,state);
  return Object.freeze({open(){if(!state.closed)state.open=true;},close(){state.open=false;state.closed=true;}});
 }
 return Object.freeze({bind,get(socket){const s=bindings.get(socket);return s?.open&&!s.closed?s.adapter:null;},has:socket=>bindings.has(socket)});
}
const menuBindings=createMenuBindings();
async function localThumbnail(){
 const file=path.resolve(__dirname,"../../assets/menus/principal.jpg");
 const stat=await fs.stat(file);
 if(!stat.isFile()||stat.size>1024*1024)throw Error("menu_card_image_invalid");
 return require("sharp")(await fs.readFile(file),{limitInputPixels:16000000}).resize(192,192,{fit:"inside",withoutEnlargement:true}).jpeg({quality:76,progressive:false}).toBuffer();
}
async function sendMenuCard(ctx,{sdk,thumbnail=localThumbnail,botName=getBotName,bindings=menuBindings,cardText}={}){
 const name=String(botName()||"Bot").trim().slice(0,32);
 const input={title:name+" • Online",subtitle:"Selecione uma categoria",text:"╭━ MENU ━╮\nEscolha uma opção abaixo.",...(cardText?{title:cardText.title,subtitle:cardText.subtitle,text:cardText.text}:{}),thumbnail:await thumbnail()};
 const native=bindings.get(ctx.sock);
 if(native)return native.send(ctx.chat,input);
 if(bindings.has(ctx.sock))throw Error("gitplog_menu_unavailable");
 const provider=sdk||require("gitplog");
 const content=buildContent(input,provider.proto);
 const message=provider.generateWAMessageFromContent(ctx.chat,content,{userJid:ctx.sock.user.id});
 if(!message?.key?.id||!message.message?.buttonsMessage)throw Error("menu_card_encode_failed");
 try{await ctx.sock.relayMessage(ctx.chat,message.message,{messageId:message.key.id});}
 catch{throw Object.assign(Error("menu_card_submission_uncertain"),{code:"ai_reply_submission_uncertain"});}
 return message;
}

async function localMenuArtwork(){
 const file=path.resolve(__dirname,"../../assets/menus/principal.jpg");
 const stat=await fs.stat(file);
 if(!stat.isFile()||stat.size>1024*1024)throw Error("menu_card_image_invalid");
 return require("sharp")(await fs.readFile(file),{limitInputPixels:16000000}).resize(960,960,{fit:"inside",withoutEnlargement:true}).jpeg({quality:84,progressive:false}).toBuffer();
}
async function sendImageMenuCard(ctx,{sdk,thumbnail=localThumbnail,artwork=localMenuArtwork,botName=getBotName,bindings=menuBindings,quick=false}={}){
 const native=bindings.get(ctx.sock);
 if(!native||typeof ctx.sock.waUploadToServer!=="function"||typeof ctx.sock.relayMessage!=="function")throw Error("gitplog_image_menu_unavailable");
 const provider=sdk||require("gitplog");
 if(typeof provider.prepareWAMessageMedia!=="function")throw Error("gitplog_image_menu_media_unavailable");
 const name=String(botName()||"Bot").trim().slice(0,32);
 const input={title:name+" • Online",subtitle:"Selecione uma categoria",text:"╭━ MENU ━╮\nEscolha uma opção abaixo.",thumbnail:await thumbnail()};
 const image=await artwork();
 if(!Buffer.isBuffer(image)||image.length<4||image.length>2*1024*1024)throw Error("menu_card_image_invalid");
 const prepared=await provider.prepareWAMessageMedia({image},{upload:ctx.sock.waUploadToServer.bind(ctx.sock)});
 const content=(quick?buildQuickCard:buildImageContent)(input,prepared?.imageMessage,provider.proto);
 const message=provider.generateWAMessageFromContent(ctx.chat,content,{userJid:ctx.sock.user.id});
 if(!message?.key?.id||!(quick?message.message?.interactiveMessage?.header?.imageMessage:message.message?.buttonsMessage?.imageMessage))throw Error("menu_card_encode_failed");
 if(quick)verifyQuickCard(message.message,provider.proto);
 const options={messageId:message.key.id,...(quick?{additionalNodes:require("./sendMenuReferencia.funcionando").menuRelayNodes(ctx.chat)}:{})};
 try{await ctx.sock.relayMessage(ctx.chat,message.message,options);}
 catch{throw Object.assign(Error("menu_card_submission_uncertain"),{code:"ai_reply_submission_uncertain"});}
 return message;
}
const sendQuickMenuCard=(ctx,options={})=>sendImageMenuCard(ctx,{...options,quick:true});
module.exports={localThumbnail,localMenuArtwork,sendMenuCard,sendImageMenuCard,sendQuickMenuCard,createMenuBindings,menuBindings};
