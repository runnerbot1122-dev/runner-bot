"use strict";
const {sendRichTable,textFallback}=require("./aiRichTable");
const eventLabels=Object.freeze({boot:"BOOT",ready:"READY",update_requested:"UPDATE REQUESTED",update_applied:"UPDATE APPLIED",update_failed:"UPDATE FAILED",update_refused:"UPDATE REFUSED",rollback_requested:"ROLLBACK REQUESTED",rollback_applied:"ROLLBACK APPLIED",rollback_failed:"ROLLBACK FAILED",restart_requested:"RESTART REQUESTED",child_exited:"CHILD EXITED"});
const formatTime=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
function makeLogTable(events){
 const rows=[];
 for(const e of (Array.isArray(events)?events.slice(-20):[])){
  if(!e||typeof e.event!=="string"||!Object.hasOwn(eventLabels,e.event)||typeof e.time!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(e.time))continue;
  const date=new Date(e.time);
  if(!Number.isFinite(date.getTime()))continue;
  const canonical=date.toISOString();
  if(canonical!==e.time&&canonical.replace(".000Z","Z")!==e.time)continue;
  rows.push([formatTime.format(date),eventLabels[e.event]]);
 }
 return {title:"📋 Manager Events — Brasília",headers:["Date / Time","Event"],rows:rows.slice(-12)};
}
async function sendLogTable(ctx,events,{send=sendRichTable}={}){
 const table=makeLogTable(events);
 if(!table.rows.length){await ctx.reply("Nenhum evento registrado.");return {format:"text"};}
 if(typeof ctx.sock?.sendMessage!=="function"){await ctx.reply(textFallback(table));return {format:"text"};}
 return send(ctx,table);
}
module.exports={makeLogTable,sendLogTable};
