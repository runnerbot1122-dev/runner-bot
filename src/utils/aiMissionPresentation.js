"use strict";
// Build presentation from authenticated diagnostic receipts, not model output.
// No raw tool data, command execution, client identity, or unverified table send.
const {buildMissionTable,STATUS}=require("./aiMissionTable");
const {parsePlan,fallbackText}=require("./aiRichResponse");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
function requestedPresentation(text){
 if(typeof text!=="string"||text.length>180)return null;
 const s=text.trim().normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/\s+/g," ");
 const match=/^(?:agora )?(?:me )?(?:mostre|mostra|exiba|apresente|mande) (?:o )?(?:resultado do )?(?:ultimo )?diagnostico (em (?:formato de )?lista interativa|com botoes|em (?:formato de )?tabela(?: nativa)?)[?!.]*$/.exec(s);
 if(!match)return null;
 return match[1].includes("lista")?"list":match[1].includes("botoes")?"quick":"table";
}
function presentation(snapshot,format){
 const table=buildMissionTable(snapshot);
 if(!table)return null;
 const title=table.title;
 const confirmed=snapshot.steps.filter(s=>s.status==="checked"||s.status==="finding").length;
 const text=title+" — "+confirmed+"/"+snapshot.steps.length+" consultas com resultado confirmado.\nRegistro do momento da solicitação; selecione uma etapa. Nenhuma consulta será repetida.";
 if(format==="table")return {kind:"table_draft",table};
 if(!["quick","list"].includes(format))return null;
 const options=snapshot.steps.map((s,i)=>({label:(i+1)+". "+s.label,description:STATUS[s.status].label,answer:s.label+": "+STATUS[s.status].label+". "+STATUS[s.status].detail+" Registro anterior; não é uma nova medição."}));
 if(options.length===1)return {kind:"text",text:title+"\n\n"+options[0].answer};
 const actual=format==="quick"&&options.length>3?"list":format;
 const plan=parsePlan(JSON.stringify({format:actual,text:actual!==format?text+"\nQuatro etapas: usei uma lista para manter todas.":text,options}));
 if(!plan)return null;
 return {kind:"interactive",plan,table};
}
function createMissionPresentation({receipts=require("./aiMissionReceipts").missionReceipts,deliver=(ctx,plan)=>require("./aiRichMenu").richMenu.presentPlan(ctx,plan),getSettings=ctx=>require("./aiChatbot").settings.get(ctx)}={}){
 return async ctx=>{
  const format=requestedPresentation(ctx?.text);
  if(!format||!allowedOwnerChat(ctx)||ctx.isGroup!==false||ctx.sender!==ctx.chat||ctx.naturalOwnerVerified!==true||ctx.isInternal||ctx.isCommand||getSettings(ctx)?.mode==="off")return false;
  const m=ctx.message?.message,direct=m?.conversation||m?.extendedTextMessage?.text;
  if(typeof direct!=="string"||direct.trim()!==ctx.text.trim()||m.extendedTextMessage?.contextInfo?.quotedMessage)return false;
  const send=text=>ctx.sock.sendMessage(ctx.chat,{text},{quoted:ctx.message});
  const snapshot=receipts.snapshot(ctx);
  if(!snapshot){await send("Não tenho um diagnóstico recente nesta conversa.");return true;}
  let result;
  try{result=presentation(snapshot,format);}catch{}
  if(!result){await send("Não consegui estruturar o registro do diagnóstico.");return true;}
  if(result.kind==="table_draft"){await send("Os dados do diagnóstico estão estruturados, mas a tabela nativa ainda não tem renderização comprovada no WhatsApp. Peça o último diagnóstico em lista interativa para consultar o registro.");return true;}
  if(result.kind==="text"){await send(result.text);return true;}
  if(!await deliver(ctx,result.plan))await send(fallbackText(result.plan));
  return true;
 };
}
module.exports={requestedPresentation,presentation,createMissionPresentation,missionPresentation:createMissionPresentation()};
