"use strict";
// Only local, truthful recovery messages. Never retry a tool or a send whose
// submission may already have succeeded; never expose raw upstream errors.
const codes=new Set(["busy","not_configured","unauthorized","rate_limit","timeout","upstream_error","model_not_found","invalid_request","provider_error","unknown_provider","empty_response","incomplete_response","output_limit","code_response_invalid","invalid_response","ai_reply_submission_uncertain"]);
const safeCode=e=>codes.has(e?.code)?e.code:"internal_error";
function failureCodes(error){
 const attempts=Array.isArray(error?.attempts)?error.attempts.slice(0,5):[];
 return [...new Set([...attempts,error].map(safeCode))];
}
function recoveryStyle(ctx){
 try{return require("./aiPersonality").store.get(ctx.chat,ctx.sender);}
 catch{return "natural";}
}
function tone(text,style){
 // Only wording varies. Do not add humor to operational failures or imply success.
 if(typeof text!=="string")return text;
 if(["adaptativo","natural","divertido","sarcastico"].includes(style)){
  return text.replace("O processamento desta solicitação falhou","Tive um problema ao processar esse pedido").replace("Um dos serviços de IA apresentou instabilidade","Um dos serviços de IA está instável").replace("Um dos serviços de IA excedeu o tempo de resposta","Um dos serviços de IA demorou demais").replace("Ainda estou processando a mensagem anterior","Ainda tô processando a mensagem anterior");
 }
 if(style==="frio")return text.replace("Fiquei sem uma resposta válida para essa pergunta.","Não obtive uma resposta válida.");
 return text;
}
// Stateless social recovery is deliberately narrow. Only an actual provider
// failure and an exact social turn can use it, never a tool or delivery error.
function socialRecovery(error,question,style,botName=""){
 const list=failureCodes(error);
 if(list.includes("ai_reply_submission_uncertain")||list.includes("busy")||!list.some(c=>["rate_limit","timeout","upstream_error","not_configured","unauthorized","model_not_found","empty_response","incomplete_response","output_limit"].includes(c)))return null;
 if(!require("./aiReasoningProfile").isSocialTurn(question,botName))return null;
 const norm=s=>String(s||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim();
 let s=norm(question),name=norm(botName);
 if(name&&s.startsWith(name)&&/^[ ,!:]/.test(s.slice(name.length)))s=s.slice(name.length).replace(/^[ ,!:]+/,"");
 s=s.replace(/[.!?]+$/,"").trim();
 const formal=style==="profissional"||style==="frio";
 let reply;
 if(/^(?:valeu|obrigad[oa]|muito obrigad[oa]|vlw|tmj|tamo junto)$/.test(s))reply=formal?"De nada.":"De nada!";
 else if(/^(?:bom dia|boa tarde|boa noite)$/.test(s))reply=s[0].toUpperCase()+s.slice(1)+"!";
 else if(/^(?:kkkk+|haha(?:ha)*)$/.test(s))reply=formal?"Entendi.":"KKK";
 else reply=formal?"Olá.":"Opa!";
 return reply+(formal?" O serviço de IA está indisponível para respostas completas neste momento.":" A IA não conseguiu gerar uma resposta completa agora, mas esta resposta é local.");
}
function recoveryText(error,{kind="conversation",question="",style,botName=""}={}){
 if(kind==="conversation"){
  const social=socialRecovery(error,question,style,botName);
  if(social)return social;
 }
 return tone(baseRecoveryText(error,{kind,question}),style);
}
function baseRecoveryText(error,{kind="conversation",question=""}={}){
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
 // A narrow hint only changes the wording; never dispatch or authorize an action.
 const task=/\b(?:execute|executar|rode|rodar|reinicie|reiniciar|atualize|atualizar|comando|deploy)\b/.test(s);
 if(task)return reason+". Não tenho confirmação de que o pedido foi concluído. Consulte o status da tarefa antes de repetir qualquer operação.";
 const followup=/^(?:e agora|continue|continua|prossiga|retome|retoma|e depois)\b/.test(s.trim());
 if(followup)return reason+". Não consegui avançar nesse ponto. Se precisar retomar, me diz qual parte você quer continuar.";
 return reason+". Fiquei sem uma resposta válida para essa pergunta. Você pode reformular o ponto principal, sem precisar repetir toda a conversa.";
}

const MEDIA=Object.freeze({
 image:{label:"imagem",alternative:"Se for um print de erro, pode me mandar a mensagem de erro em texto que eu tento ajudar por ela."},
 audio:{label:"áudio",alternative:"Se for uma pergunta, pode mandar por escrito; não preciso do áudio para responder ao texto."},
 document:{label:"PDF",alternative:"Se precisar de uma parte específica, pode colar um trecho não confidencial aqui."},
 video:{label:"vídeo",alternative:"Se a dúvida for sobre uma cena específica, descreva o trecho que quer entender."},
 artifact:{label:"documento",alternative:"Posso organizar o conteúdo em partes menores antes de gerar o arquivo."}
});
function mediaRecoveryText(error,kind,{style}={}){
 return tone(baseMediaRecoveryText(error,kind),style);
}
function baseMediaRecoveryText(error,kind){
 const list=failureCodes(error);
 if(list.includes("ai_reply_submission_uncertain"))return null;
 const media=Object.hasOwn(MEDIA,kind)?MEDIA[kind]:null;
 if(!media)return recoveryText(error);
 let reason;
 if(list.includes("rate_limit"))reason="O serviço de IA atingiu o limite de solicitações.";
 else if(list.includes("timeout"))reason="O serviço de IA demorou além do tempo disponível.";
 else if(list.includes("upstream_error"))reason="O serviço de IA está instável.";
 else if(list.includes("not_configured")||list.includes("unauthorized"))reason="O serviço de IA está com um problema de configuração ou acesso.";
 else if(list.includes("model_not_found"))reason="O modelo configurado não está disponível.";
 else if(list.includes("invalid_request"))reason="O serviço recusou o pedido de análise ou geração.";
 else if(list.includes("empty_response")||list.includes("incomplete_response")||list.includes("output_limit"))reason="O serviço não devolveu um resultado completo.";
 else reason="Não obtive um resultado válido para esse pedido.";
 return reason+(kind==="artifact"?" Ainda não tenho o documento completo para entregar.":" Ainda não tenho uma análise completa "+(kind==="image"?"da ":"do ")+media.label+".")+" "+media.alternative;
}
module.exports={safeCode,failureCodes,recoveryText,mediaRecoveryText,recoveryStyle};
