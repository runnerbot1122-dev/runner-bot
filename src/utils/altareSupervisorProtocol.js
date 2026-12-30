"use strict";
const {randomUUID}=require("node:crypto");
const VERSION="altare-manager-v1";
const ACTIONS=new Set(["update","rollback","restart","logs"]);
const ID=/^[a-f0-9-]{36}$/;
const ERROR=/^[A-Z0-9_]{1,64}$/;
const EVENT=new Set(["boot","ready","update_requested","rollback_requested","restart_requested","update_applied","rollback_applied","update_refused","update_failed","rollback_failed","child_exited"]);
function fail(code){return Object.assign(Error(code),{code});}
function isId(v){return typeof v==="string"&&ID.test(v);}
function shape(m,keys){return m&&typeof m==="object"&&!Array.isArray(m)&&Object.keys(m).sort().join(",")===keys.split(",").sort().join(",");}
function validReceipt(r){
 if(!r||r.fromMe!==true||typeof r.remoteJid!=="string"||typeof r.id!=="string"||! /^[A-Za-z0-9_-]{1,128}$/.test(r.id))return false;
 if(shape(r,"remoteJid,id,fromMe"))return /^[0-9]+@(s\.whatsapp\.net|lid)$/.test(r.remoteJid);
 return shape(r,"remoteJid,id,fromMe,actor")&&/^\d+(?:-\d+)?@g\.us$/.test(r.remoteJid)&&typeof r.actor==="string"&&/^\d+(?::\d+)?@(s\.whatsapp\.net|c\.us|lid)$/.test(r.actor);
}
function errorCode(e){return typeof e?.code==="string"&&ERROR.test(e.code)?e.code:"SUPERVISOR_ERROR";}
function createJournal({clock=()=>new Date().toISOString(),limit=20}={}){
 const items=[];
 return {add(event){if(!EVENT.has(event))throw fail("INVALID_EVENT");items.push({time:clock(),event});if(items.length>limit)items.shift();},list(){return items.map(x=>({...x}));}};
}
function attachSupervisor({child,prepare,execute,journal=createJournal(),clock=Date.now,ttl=30000}){
 if(!child||typeof prepare!=="function"||typeof execute!=="function")throw fail("SUPERVISOR_REQUIRED");
 let pending=null,checking=false,running=false,closed=false;
 const send=m=>{if(closed||!child.connected)return;try{child.send({...m,protocol:VERSION},()=>{});}catch{}};
 const reply=(id,body)=>send({id,...body});
 const reject=(id,code)=>reply(id,{ok:false,code});
 const expire=()=>{if(pending&&clock()>=pending.until)pending=null;};
 async function handle(m){
  if(closed||m?.protocol!==VERSION||!isId(m.id))return;
  expire();
  if(m.kind==="prepare"&&shape(m,"protocol,id,kind,action")&&ACTIONS.has(m.action)){
   if(m.action==="logs"){reply(m.id,{ok:true,events:journal.list()});return;}
   if(checking||pending||running){reject(m.id,"SUPERVISOR_BUSY");return;}
   checking=true;
   try{
    const data=await prepare(m.action);
    if(closed)return;
    const ticket=randomUUID();
    pending={action:m.action,ticket,data,until:clock()+ttl};
    reply(m.id,{ok:true,ticket});
   }catch(e){reject(m.id,errorCode(e));}
   finally{checking=false;}
   return;
  }
  if(m.kind==="commit"&&(shape(m,"protocol,id,kind,ticket")||shape(m,"protocol,id,kind,ticket,receipt"))&&isId(m.ticket)){
   if(!pending||pending.ticket!==m.ticket||running){reject(m.id,"INVALID_TICKET");return;}
   if(Object.hasOwn(m,"receipt")&&(pending.action!=="update"||!validReceipt(m.receipt))){reject(m.id,"INVALID_RECEIPT");return;}
   const job=pending;pending=null;running=true;
   journal.add(job.action+"_requested");
   reply(m.id,{ok:true});
   try{await execute(job.action,job.data,m.receipt);}
   catch(e){if(job.action==="update"||job.action==="rollback")journal.add(job.action+"_failed");}
   finally{running=false;}
   return;
  }
  reject(m.id,"INVALID_REQUEST");
 }
 const listener=m=>{void handle(m).catch(()=>{});};
 child.on("message",listener);
 const close=()=>{closed=true;pending=null;child.removeListener("message",listener);child.removeListener("disconnect",close);};
 child.once("disconnect",close);
 return {close,journal};
}
function createClient({channel=process,timeout=20000}={}){
 function request(kind,fields){
  if(!channel.connected||typeof channel.send!=="function")return Promise.reject(fail("SUPERVISOR_UNAVAILABLE"));
  const id=randomUUID();
  return new Promise((resolve,reject)=>{
   let timer;
   const cleanup=()=>{clearTimeout(timer);channel.removeListener("message",onMessage);channel.removeListener("disconnect",onDisconnect);};
   const onDisconnect=()=>{cleanup();reject(fail("SUPERVISOR_UNAVAILABLE"));};
   const onMessage=m=>{
    if(m?.protocol!==VERSION||m.id!==id)return;
    cleanup();
    if(m.ok===true)resolve(m);
    else reject(fail(typeof m.code==="string"&&ERROR.test(m.code)?m.code:"SUPERVISOR_ERROR"));
   };
   channel.on("message",onMessage);channel.once("disconnect",onDisconnect);
   timer=setTimeout(()=>{cleanup();reject(fail("SUPERVISOR_TIMEOUT"));},timeout);
   try{channel.send({protocol:VERSION,id,kind,...fields},err=>{if(err){cleanup();reject(fail("SUPERVISOR_UNAVAILABLE"));}});}
   catch{cleanup();reject(fail("SUPERVISOR_UNAVAILABLE"));}
  });
 }
 return {prepare(action){if(!ACTIONS.has(action))return Promise.reject(fail("INVALID_REQUEST"));return request("prepare",{action});},commit(ticket,receipt){if(!isId(ticket))return Promise.reject(fail("INVALID_TICKET"));if(receipt!==undefined&&!validReceipt(receipt))return Promise.reject(fail("INVALID_RECEIPT"));return request("commit",receipt===undefined?{ticket}:{ticket,receipt});}};
}
module.exports={VERSION,createJournal,attachSupervisor,createClient};
