"use strict";
// Review only the scoped executor receipts. A local result is not a client
// delivery acknowledgement. Never infer success from model narration.
const {validateResult,resultLabel,failureLabel}=require("./aiToolResult");
function reviewIntent(text,botName=""){
 const s=require("./aiLocalQueryText").localQueryText(text,botName);
 return /^(?:verifique (?:a |o resultado da )?ultima tarefa|revise (?:a )?ultima tarefa|(?:mostre|mostra) (?:as )?evidencias da ultima tarefa|verificacao da ultima tarefa|revisao da ultima tarefa)$/.test(s);
}
function reviewTask(task){
 if(!task||!Array.isArray(task.steps)||!task.steps.length)return "Não tenho registros recentes para revisar neste chat.";
 const lines=["Revisão local da última tarefa:"];
 let completed=0,observed=0;
 const labels={handled_error:"falha informada pelo comando",unconfirmed:"execução não confirmada; não repetir automaticamente",blocked:"bloqueada antes da execução",pending:"ainda não confirmada como iniciada"};
 for(const [i,step] of task.steps.entries()){
  if(step.status==="completed"){
   completed++;
   const value=validateResult(step.name,step.result);
   if(value)observed++;
   lines.push((i+1)+". "+step.name+": "+(value?"resultado local registrado ("+resultLabel(value)+")":"conclusão registrada pelo executor, sem resultado numérico ou categórico validado"));
  }else lines.push((i+1)+". "+step.name+": "+(labels[step.status]||"estado desconhecido")+(failureLabel(step.reason)?" ("+failureLabel(step.reason)+")":""));
 }
 lines.push("","Conclusões registradas: "+completed+"/"+task.steps.length+". Resultados locais validados pelo formato: "+observed+".");
 lines.push("Esses registros não comprovam recebimento ou visualização no aparelho. Nenhum comando foi executado novamente nesta revisão.");
 return lines.join("\n");
}
module.exports={reviewIntent,reviewTask};
