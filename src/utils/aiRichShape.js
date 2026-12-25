"use strict";
// Read-only shape report for a quoted message. Never log or return payload values.
const wrappers=["botForwardedMessage","viewOnceMessage","viewOnceMessageV2","ephemeralMessage","documentWithCaptionMessage","editedMessage"];
const primitiveTypes=new Set(["GenATableUXPrimitive","GenAIMarkdownTextUXPrimitive","FOATextPrimitive","GenAICodeUXPrimitive","GenAIImagePrimitive"]);
function inspectQuoted(message){
 const quoted=message?.extendedTextMessage?.contextInfo?.quotedMessage;
 if(!quoted||typeof quoted!=="object")return {status:"no_quote"};
 const report={status:"not_rich",path:[],rootContext:Boolean(quoted.messageContextInfo)};
 let node=quoted;
 for(let depth=0;depth<8;depth++){
  if(node.richResponseMessage&&typeof node.richResponseMessage==="object"){
   const rich=node.richResponseMessage;
   report.status="rich";report.path.push("richResponseMessage");
   report.classic=Array.isArray(rich.submessages)?rich.submessages.length:0;
   report.blockTypes=Array.isArray(rich.submessages)?rich.submessages.slice(0,20).map(x=>{const type=x?.messageType;const code=Number.isSafeInteger(type)&&type>=0&&type<=255?String(type):"?";return code+":"+(x?.tableMetadata?"tabela":typeof x?.messageText==="string"?"texto":"outro");}):[];
   report.tableBlocks=Array.isArray(rich.submessages)?rich.submessages.slice(0,50).filter(x=>x?.tableMetadata).length:0;
   report.unified=Boolean(rich.unifiedResponse?.data);
   report.channel=Boolean(rich.contextInfo?.forwardedNewsletterMessageInfo);
   const data=rich.unifiedResponse?.data;
   if(data instanceof Uint8Array&&data.byteLength<=65536){
    try{
     const model=JSON.parse(Buffer.from(data).toString("utf8"));
     const sections=Array.isArray(model?.sections)?model.sections.slice(0,50):[];
     report.sections=sections.length;
     report.primitives=sections.map(s=>{const t=s?.view_model?.primitive?.__typename;return primitiveTypes.has(t)?t:"other";});
     report.rootType=model?.__typename==="GenAIUnifiedResponse";
     report.sectionTypes=sections.filter(s=>s?.__typename==="GenAIUnifiedResponseSection").length;
    }catch{report.unifiedParse="unavailable";}
   }else if(report.unified){report.unifiedParse="unavailable";}
   return report;
  }
  const wrapper=wrappers.find(k=>node[k]?.message&&typeof node[k].message==="object");
  if(wrapper){report.path.push(wrapper);node=node[wrapper].message;continue;}
  if(node.protocolMessage?.editedMessage&&typeof node.protocolMessage.editedMessage==="object"){
   report.path.push("protocolMessage.editedMessage");node=node.protocolMessage.editedMessage;continue;
  }
  report.path.push(node.imageMessage?"imageMessage":node.documentMessage?"documentMessage":node.extendedTextMessage?"extendedTextMessage":typeof node.conversation==="string"?"conversation":"other");
  return report;
 }
 report.status="depth_limit";return report;
}
function formatShape(r){
 if(r.status==="no_quote")return "Responda diretamente à tabela que deseja inspecionar.";
 return ["Runner Rich — inspeção somente leitura","Estado: "+r.status,"Estrutura: "+r.path.join(" > "),"Contexto externo: "+(r.rootContext?"sim":"não"),...(r.status==="rich"?["Submensagens: "+r.classic,"Ordem dos blocos: "+r.blockTypes.join(" > "),"Blocos de tabela: "+r.tableBlocks,"Unified: "+(r.unified?"sim":"não"),"Canal: "+(r.channel?"sim":"não"),...(r.sections===undefined?[]:["Seções: "+r.sections,"Primitivas: "+r.primitives.join(", "),"Tipo raiz reconhecido: "+r.rootType,"Seções tipadas: "+r.sectionTypes]),...(r.unifiedParse?["JSON: indisponível"]:[])]:[]),"Sem conteúdo das células, dados pessoais ou retransmissão. A citação pode omitir campos do original."].join("\n");
}
module.exports={inspectQuoted,formatShape};
