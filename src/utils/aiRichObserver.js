"use strict";
// Explicit owner-armed, short-lived, read-only structural observation.
// Never stores the raw message, values from cells, IDs in reports, or transport secrets.
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {inspectQuoted,formatShape}=require("./aiRichShape");
const TTL=5*60*1000,MAX_CHATS=4,MAX_SNAPSHOTS=16;
const chatPattern=/^(?:\d+@(?:s\.whatsapp\.net|lid)|\d+(?:-\d+)?@g\.us)$/;
const idValid=id=>typeof id==="string"&&id.length>0&&id.length<=160;
const group=chat=>chat.endsWith("@g.us");
const allowedWrappers=["botForwardedMessage","ephemeralMessage"];
// No view-once, disappearing or edited-message inspection.
function inspectDecoded(message){
 let node=message;
 const path=[];
 for(let i=0;i<5;i++){
  if(!node||typeof node!=="object"||node.viewOnceMessage||node.viewOnceMessageV2||node.viewOnceMessageV2Extension||node.ephemeralMessage||node.protocolMessage||node.editedMessage)return null;
  if(node.richResponseMessage&&typeof node.richResponseMessage==="object"){
   const rich=node.richResponseMessage;
   const shape=inspectQuoted({extendedTextMessage:{contextInfo:{quotedMessage:message}}});
   if(shape.status!=="rich")return null;
   // Only known content-layout fields; do not walk arbitrary metadata or payload values.
   const tables=[];
   const blocks=Array.isArray(rich.submessages)?rich.submessages.slice(0,12):[];
   for(const block of blocks){
    if(!block?.tableMetadata||typeof block.tableMetadata!=="object")continue;
    const metadata=block.tableMetadata;
    const rows=Array.isArray(metadata.rows)?metadata.rows.slice(0,36):[];
    tables.push({
     titlePresent:typeof metadata.title==="string"&&metadata.title.length>0,
     rowCount:Math.min(Array.isArray(metadata.rows)?metadata.rows.length:0,1000),
     headerCount:rows.filter(r=>r?.isHeading===true).length,
     columns:rows.map(r=>Math.min(Array.isArray(r?.items)?r.items.length:0,100))
    });
   }
   if(!tables.length&&!shape.primitives?.includes("GenATableUXPrimitive"))return null;
   return {shape,tables,layoutType:Number.isSafeInteger(rich.messageType)&&rich.messageType>=0&&rich.messageType<=255?rich.messageType:null};
  }
  const k=allowedWrappers.find(w=>w!=="ephemeralMessage"&&node[w]?.message&&typeof node[w].message==="object");
  if(!k||path.includes(k))return null;
  path.push(k);node=node[k].message;
 }
 return null;
}
function createObserver({now=Date.now,authorize=allowedOwnerChat}={}){
 const sockets=new WeakMap();
 function eligible(ctx){
  return Boolean(ctx?.sock&&typeof ctx.sock==="object"&&typeof ctx.chat==="string"&&chatPattern.test(ctx.chat)&&ctx.message?.key?.remoteJid===ctx.chat&&ctx.message.key.fromMe===false&&idValid(ctx.message.key.id)&&ctx.isInternal!==true&&ctx.aiToolCall!==true&&authorize(ctx));
 }
 function active(sock){
  const map=sockets.get(sock);
  if(map)for(const [chat,state] of map)if(state.until<=now())map.delete(chat);
  return map;
 }
 function arm(ctx){
  if(!eligible(ctx))return {status:"forbidden"};
  let map=active(ctx.sock);
  if(!map){map=new Map();sockets.set(ctx.sock,map);}
  if(!map.has(ctx.chat)&&map.size>=MAX_CHATS)return {status:"busy"};
  map.set(ctx.chat,{until:now()+TTL,snapshots:new Map()});
  return {status:"armed"};
 }
 function stop(ctx){
  if(!eligible(ctx))return {status:"forbidden"};
  active(ctx.sock)?.delete(ctx.chat);
  return {status:"stopped"};
 }
 function capture(sock,m){
  const key=m?.key,chat=key?.remoteJid;
  if(!sock||typeof sock!=="object"||typeof chat!=="string"||!chatPattern.test(chat)||key.fromMe!==false||!idValid(key.id))return false;
  const state=active(sock)?.get(chat);
  if(!state)return false;
  if(group(chat)&&(typeof key.participant!=="string"||key.participant.length>120))return false;
  let report;
  try{report=inspectDecoded(m.message);}catch{return false;}
  if(!report)return false;
  if(state.snapshots.has(key.id))return false;
  if(state.snapshots.size>=MAX_SNAPSHOTS)state.snapshots.delete(state.snapshots.keys().next().value);
  state.snapshots.set(key.id,{participant:group(chat)?key.participant:null,report});
  return true;
 }
 function compare(ctx){
  if(!eligible(ctx))return {status:"forbidden"};
  const quoted=ctx.message.message?.extendedTextMessage?.contextInfo;
  if(!idValid(quoted?.stanzaId)||!quoted?.quotedMessage)return {status:"no_quote"};
  if(quoted.remoteJid&&quoted.remoteJid!==ctx.chat)return {status:"not_found"};
  const state=active(ctx.sock)?.get(ctx.chat);
  const saved=state?.snapshots.get(quoted.stanzaId);
  if(!saved||(group(ctx.chat)&&quoted.participant!==saved.participant))return {status:"not_found"};
  const cited=inspectDecoded(quoted.quotedMessage);
  state.snapshots.delete(quoted.stanzaId);
  return {status:"compared",original:saved.report,quoted:cited};
 }
 return {arm,stop,capture,compare};
}
function formatComparison(r){
 if(r.status==="armed")return "Observação Rich ativada por 5 minutos nesta conversa. Aguarde uma nova tabela e responda diretamente a ela com o comando investigar.";
 if(r.status==="stopped")return "Observação encerrada; resumos descartados.";
 if(r.status==="busy")return "Limite de observações ativas atingido.";
 if(r.status==="no_quote")return "Responda diretamente à mensagem da tabela.";
 if(r.status==="not_found")return "O objeto original não foi observado nesta sessão e conversa. Ative a observação antes de receber outra tabela. Encaminhar uma mensagem não recupera o envio original.";
 if(r.status!=="compared")return "Inspeção indisponível.";
 const describe=(label,x)=>{
  if(!x)return [label+": estrutura de tabela não disponível na citação."];
  return [label+":",formatShape(x.shape).split("\n").slice(1,-1).join("\n"),"Tipo de layout: "+(x.layoutType??"não informado"),...x.tables.map((t,i)=>"Tabela "+(i+1)+": "+t.rowCount+" linhas; "+t.headerCount+" cabeçalho(s) observado(s); colunas por linha: "+t.columns.join(", ")+"; título: "+(t.titlePresent?"sim":"não"))];
 };
 const equal=r.quoted!==null&&JSON.stringify(r.original)===JSON.stringify(r.quoted);
 return ["Runner Rich — investigador",...describe("Objeto recebido pelo SDK",r.original),"",...describe("Objeto citado",r.quoted),"","Comparação estrutural: "+(equal?"igual nos campos analisados":"diferenças ou campos indisponíveis"),"Objeto já decodificado pelo SDK; não é código-fonte do emissor nem pacote de rede original. Sem valores das células, identificadores ou retransmissão."].join("\n");
}
const observer=createObserver();
module.exports={inspectDecoded,createObserver,formatComparison,observer};
