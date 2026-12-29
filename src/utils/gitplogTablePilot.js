"use strict";
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {createGitplogTableAdapter,prepareGitplogTable}=require("../../packages/runner-baileys/gitplog-table");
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
function liveTableApproved(ctx,env=process.env){
 if(ctx?.sessionId!==require("./gitplogBootMode").SESSION)return false;
 try{return require("./gitplogBootMode").assertLiveSdkMode(env)==="gitplog";}catch{return false;}
}
function createPilot({verifyFactory=exactGitplogFactory,authorize=allowedOwnerChat,reportDeliveryApproved=()=>false,liveBindingApproved=()=>false}={}){
 const bindings=new WeakMap();
 function bind({socket,factory,sessionId,managed,env=process.env}){
  const explicitPilot=env.RUNNER_GITPLOG_TABLE_PILOT==="true"&&env.RUNNER_GITPLOG_PILOT_SESSION===sessionId;
  if(!socket||typeof socket!=="object"||managed||(!explicitPilot&&!liveBindingApproved({sessionId},env))||
   typeof sessionId!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)||!verifyFactory(factory))return null;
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
 // Structured reports use the same exact bound socket as the synthetic pilot.
 // The singleton never authorizes report delivery until independently approved.
 function has(socket){return Boolean(socket&&bindings.has(socket));}
 function prepareReport(ctx,input){
  const state=bindings.get(ctx?.sock);
  const scope={socket:ctx?.sock,chat:ctx?.chat,sender:ctx?.sender,sessionId:ctx?.sessionId,id:ctx?.message?.key?.id};
  const current=()=>state&&state.open&&!state.closed&&ctx.sock===scope.socket&&ctx.chat===scope.chat&&ctx.sender===scope.sender&&ctx.sessionId===scope.sessionId&&ctx.sessionId===state.sessionId&&ctx.message?.key?.id===scope.id&&typeof scope.id==="string"&&scope.id.length>0&&ctx.message.key.remoteJid===scope.chat&&ctx.message.key.fromMe===false&&!ctx.isInternal&&ctx.aiToolCall!==true&&authorize(ctx)&&reportDeliveryApproved(ctx)===true;
  if(!current())return null;
  // Validate and copy before exposing a one-use closure. Do not drop a
  // description: this provider's public table contract has no such field.
  let table;
  try{
   if(input.description)return null;
   const normalized=prepareGitplogTable({title:input.title,headers:input.headers,rows:input.rows}).table;
   table={title:normalized.title,headers:normalized.headers,rows:normalized.rows};
  }catch{return null;}
  let used=false;
  return async()=>{
   if(used||!current())throw Error("gitplog_table_unavailable");
   used=true;
   return state.adapter.sendTable(scope.chat,table);
  };
 }
 return Object.freeze({bind,run,has,prepareReport});
}
const pilot=createPilot({reportDeliveryApproved:liveTableApproved,liveBindingApproved:liveTableApproved});
module.exports={createPilot,pilot,exactGitplogFactory,liveTableApproved};
