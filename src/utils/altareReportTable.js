"use strict";
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {admin}=require("./altareAdmin");
const {sendRichTable}=require("./aiRichTable");
function makeTable(r,kind){
 const common=[["Runtime","Node.js"],["Version",r.node],["Platform",r.platform],["Architecture",r.arch],["Hosting",r.host],["Commit",r.commit||"Unavailable"]];
 const rows=kind==="diagnostics"?[...common,["Memory (RSS)",r.rssMiB+" MiB"],["Free disk",r.diskFreeMiB===null?"Unavailable":r.diskFreeMiB+" MiB"],["Uptime",Math.floor(r.uptimeSeconds/60)+" min "+r.uptimeSeconds%60+" s"]]:common;
 return {title:kind==="diagnostics"?"🖥️ System Diagnostics":"📦 Runtime Environment",headers:["Property","Value"],rows};
}
function createReportCommand(kind,{read=admin,send=sendRichTable}={}){
 const diagnostic=kind==="diagnostics",name=diagnostic?["diagnostico","diagnostics","healthcheck"]:["versao","version"];
 return {name,description:diagnostic?"Diagnóstico local em tabela":"Versão instalada em tabela",async execute(ctx){
  if(!allowedOwnerChat(ctx)||ctx.isInternal||ctx.aiToolCall===true){await ctx.reply("Comando exclusivo do dono do bot.");return {ok:false};}
  if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+name[0]+" sem argumentos.");return {ok:false};}
  let spec;
  try{spec=makeTable(await (diagnostic?read.diagnostics(ctx):read.version(ctx)),kind);}
  catch{await ctx.reply("Consulta indisponível.");return {ok:false};}
  // Native Gitplog table where the connected socket supports it; readable
  // fallback only before native submission. No duplicate send after uncertainty.
  try{await send(ctx,spec);return {ok:true};}
  catch{return {ok:false,code:"table_submission_failed"};}
 }};
}
module.exports={makeTable,createReportCommand};
