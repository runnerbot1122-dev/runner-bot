"use strict";
// Only local, truthful recovery messages. Never retry a tool or a send whose
// submission may already have succeeded; never expose raw upstream errors.
const codes=new Set(["busy","not_configured","unauthorized","rate_limit","timeout","upstream_error","model_not_found","invalid_request","provider_error","unknown_provider","empty_response","incomplete_response","output_limit","code_response_invalid","invalid_response","ai_reply_submission_uncertain"]);
const safeCode=e=>codes.has(e?.code)?e.code:"internal_error";
function failureCodes(error){
 const attempts=Array.isArray(error?.attempts)?error.attempts.slice(0,5):[];
 return [...new Set([...attempts,error].map(safeCode))];
}
function recoveryText(error,{kind="conversation",question=""}={}){
 const list=failureCodes(error),s=String(question||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 if(list.includes("ai_reply_submission_uncertain"))return null;
 if(list.includes("busy"))return "Ainda estou processando a mensagem anterior. Não iniciei outra tarefa em paralelo.";
 let reason="O processamento desta solicitação falhou";
 if(list.includes("incomplete_response")||list.includes("output_limit")||list.includes("code_response_invalid"))reason="A geração não terminou com uma resposta completa";
 else if(list.includes("rate_limit"))reason="Um dos serviços de IA atingiu o limite de solicitações";
 else if(list.includes("timeout"))reason="Um dos serviços de IA excedeu o tempo de resposta";
 else if(list.includes("unauthorized")||list.includes("not_configured"))reason="Há um problema de acesso ou configuração nos serviços de IA";
 else if(list.includes("model_not_found"))reason="Um dos modelos configurados está indisponível";
 else if(list.includes("upstream_error"))reason="Um dos serviços de IA apresentou instabilidade";
 if(kind==="code"){
  const next=/\b(?:html|site|pagina web)\b/.test(s)?"Posso começar pelo HTML e CSS de uma página única, com as seções principais, e acrescentar os recursos extras depois.": "Posso dividir o código em uma primeira versão funcional e os complementos.";
  return reason+". Não tenho um código completo para te entregar ainda. "+next;
 }
 return reason+". Não vou inventar um resultado nem repetir uma ação sem saber se ela já aconteceu. Se for uma tarefa, consulte o status dela; se for uma pergunta, posso retomar pelo ponto principal.";
}
module.exports={safeCode,failureCodes,recoveryText};
