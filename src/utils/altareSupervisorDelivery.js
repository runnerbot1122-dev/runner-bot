"use strict";
const {progressText,progressKey}=require("./altareUpdateProgress");
const {VERSION}=require("./altareSupervisorProtocol");
const SHA=/^[a-f0-9]{40}$/;
function createDelivery({channel=process,revision=()=>process.env.BOT_BUILD_COMMIT,enabled=()=>process.env.RUNNER_HOST==="altare"&&process.env.RUNNER_SUPERVISOR==="true",isOwner=jid=>require("./permissions").isOwner(jid),getName=()=>require("./botNameStore").getBotName()}={}){
 let socket=null,listening=false;
 const handled=new Set();
 const send=m=>{try{if(channel.connected)channel.send({...m,protocol:VERSION},()=>{});}catch{}};
 async function handle(m){
  if(m?.protocol!==VERSION||m.kind!=="delivery"||typeof m.id!=="string"||! /^[a-f0-9-]{36}$/.test(m.id)||handled.has(m.id))return;
  if(!enabled()||!socket)return;
  const result=m.outcome,key=progressKey(m.receipt,m.receipt?.remoteJid);
  const group=key?.remoteJid.endsWith("@g.us");
  const actor=group?m.receipt?.actor:key?.remoteJid;
  if(!key||typeof actor!=="string"||!isOwner(actor)||!result||result.ready!==true||typeof result.applied!=="boolean"||!SHA.test(result.revision)||result.revision!==revision()){
   send({kind:"delivery_ack",id:m.id,ok:false});return;
  }
  if(handled.size>=64)handled.delete(handled.values().next().value);
  handled.add(m.id);
  const live=socket;
  try{
   if(group){
    const metadata=await live.groupMetadata(key.remoteJid);
    const members=metadata?.participants;
    if(!Array.isArray(members)||!members.some(p=>[p.id,p.jid,p.lid,p.phoneNumber].includes(actor)))throw Error("OWNER_NOT_IN_GROUP");
    if(socket!==live||!isOwner(actor))throw Error("OWNER_CONTEXT_CHANGED");
   }
   let text;
   if(result.applied)text=progressText(getName(),"ready",result);
   else text="Atualização não concluída. Versão anterior restaurada.\nCommit: `"+result.revision.slice(0,12)+"`";
   await live.sendMessage(key.remoteJid,{text,edit:key});
   send({kind:"delivery_ack",id:m.id,ok:true});
  }catch{send({kind:"delivery_ack",id:m.id,ok:false});}
 }
 function open(sock){
  if(!enabled()||!channel.connected||!SHA.test(revision())||typeof sock?.sendMessage!=="function")return;
  socket=sock;
  if(!listening){channel.on("message",handle);listening=true;}
  send({kind:"ready",revision:revision()});
 }
 function close(sock){if(socket===sock)socket=null;}
 return {open,close};
}
const delivery=createDelivery();
module.exports={createDelivery,delivery};
