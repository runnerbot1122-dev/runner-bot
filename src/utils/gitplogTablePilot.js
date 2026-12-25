"use strict";
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {createGitplogTableAdapter}=require("../../packages/runner-baileys/gitplog-table");
const fs=require("node:fs");
const path=require("node:path");
function exactGitplogFactory(factory){
 try{
  const sdk=require("gitplog");
  if(typeof factory!=="function"||!(factory===sdk.default||factory===sdk.makeWASocket))return false;
  let dir=path.dirname(require.resolve("gitplog"));
  for(let i=0;i<5;i++){
   const manifestPath=path.join(dir,"package.json");
   if(fs.existsSync(manifestPath)){
    const manifest=JSON.parse(fs.readFileSync(manifestPath,"utf8"));
    if(manifest.name)return manifest.name==="gitplog"&&manifest.version==="1.1.1";
   }
   const parent=path.dirname(dir);
   if(parent===dir)break;
   dir=parent;
  }
 }catch{}
 return false;
}
function createPilot({verifyFactory=exactGitplogFactory,authorize=allowedOwnerChat}={}){
 const bindings=new WeakMap();
 function bind({socket,factory,sessionId,managed,env=process.env}){
  if(!socket||typeof socket!=="object"||managed||env.RUNNER_GITPLOG_TABLE_PILOT!=="true"||
   typeof sessionId!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)||
   env.RUNNER_GITPLOG_PILOT_SESSION!==sessionId||!verifyFactory(factory))return null;
  const adapter=createGitplogTableAdapter(socket,{enabled:true});
  if(!adapter.capabilities.available||bindings.has(socket))return null;
  const state={sessionId,adapter,open:false,closed:false,used:false};
  bindings.set(socket,state);
  return Object.freeze({
   open(){if(!state.closed)state.open=true;},
   close(){state.open=false;state.closed=true;}
  });
 }
 async function run(ctx){
  if(!authorize(ctx)||ctx.isInternal||ctx.aiToolCall===true||ctx.message?.key?.fromMe!==false||
   typeof ctx.message?.key?.id!=="string"||!ctx.message.key.id||ctx.message.key.remoteJid!==ctx.chat)
   return {ok:false,code:"forbidden"};
  const state=bindings.get(ctx.sock);
  if(!state||!state.open||state.closed||ctx.sessionId!==state.sessionId)return {ok:false,code:"pilot_unavailable"};
  if(state.used)return {ok:false,code:"pilot_used"};
  state.used=true; // One synthetic table per connected socket; never retry uncertain delivery.
  try{
   const result=await state.adapter.sendTable(ctx.chat,{title:"Runner — teste Gitplog",headers:["Recurso","Estado"],rows:[["Tabela","Teste"],["Layout","Nativo"],["Cliente","A confirmar"]]});
   return {ok:true,...result};
  }catch{return {ok:false,code:"submission_uncertain"};}
 }
 return Object.freeze({bind,run});
}
const pilot=createPilot();
module.exports={createPilot,pilot,exactGitplogFactory};
