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
// Historical recall is separate from dispatch: no model, new query, or
// execution. Only the authenticated caller's scoped ledger is consulted.
const RESULT_INTENTS=Object.freeze([
 [/^(?:qual (?:foi|era) (?:o )?(?:ultimo ping|ultimo tempo de resposta|ultimo teste de latencia)|quanto deu o ultimo ping)$/,"bot_ping","latency_ms"],
 [/^(?:qual (?:foi|era) (?:a )?(?:ultima temperatura|temperatura da ultima consulta)|quanto deu a ultima consulta de clima)$/,"query_weather","temperature_c"],
 [/^(?:qual (?:foi|era) (?:o )?ultimo (?:ddd consultado|estado consultado)|qual estado retornou a ultima consulta de ddd)$/,"lookup_ddd","state_code"],
 [/^(?:qual (?:foi|era) (?:a )?(?:ultima versao do node(?:\.js)? registrada|versao do node(?:\.js)? da ultima consulta))$/,"query_hosting","node_version"],
 [/^(?:qual (?:foi|era) (?:o )?(?:ultimo consumo de memoria registrado|rss da ultima consulta))$/,"query_hosting","rss_mib"],
 [/^(?:qual (?:foi|era) (?:o )?(?:ultimo uptime registrado|uptime da ultima consulta))$/,"query_hosting","uptime_s"]
]);
function recallIntent(text,botName=""){
 const s=require("./aiLocalQueryText").localQueryText(text,botName);
 if(/^(?:mostre|mostra|liste|lista|me mostre) (?:o )?(?:historico de tarefas|historico das tarefas|ultimas tarefas|tarefas recentes)$/.test(s))return {kind:"history"};
 if(/^(?:qual (?:foi|era) (?:o )?ultimo resultado|quanto deu a ultima operacao)$/.test(s))return {kind:"last"};
 const match=RESULT_INTENTS.find(([p])=>p.test(s));
 return match?{kind:"metric",name:match[1],resultKind:match[2]}:null;
}
function recallTask(intent,history){
 const tasks=Array.isArray(history)?history:[];
 const none="Não tenho esse resultado registrado nas tarefas recentes deste chat.";
 if(!tasks.length)return none;
 if(intent.kind==="history")return "Tarefas recentes deste chat (mais recente primeiro):\n"+tasks.slice().reverse().map((t,i)=>(i+1)+". "+require("./aiTaskLedger").taskSummary(t)).join("\n\n")+"\n\nHistórico local; nenhuma operação foi repetida.";
 if(intent.kind==="last"){
  const t=tasks.at(-1);
  const step=t?.steps?.at(-1);
  const result=step?.status==="completed"?validateResult(step.name,step.result):null;
  return result?"Último resultado registrado: "+resultLabel(result)+". Nenhuma nova operação executada.":"A última tarefa não tem um resultado final confirmado. Nenhuma operação foi repetida.";
 }
 if(intent.kind==="metric"){
  // Do not substitute an older successful receipt for a more recent failed
  // invocation of the same tool. Different valid metric kinds are independent.
  for(const task of tasks.slice().reverse())for(const step of (task.steps||[]).slice().reverse()){
   if(step.name!==intent.name)continue;
   const value=step.status==="completed"?validateResult(step.name,step.result):null;
   if(value&&value.kind!==intent.resultKind)continue;
   if(value)return "Resultado registrado anteriormente: "+resultLabel(value)+". Não é uma consulta em tempo real.";
   if(step.status!=="pending")return "A consulta mais recente dessa ferramenta não tem um resultado confirmado"+(failureLabel(step.reason)?": "+failureLabel(step.reason):"")+". Nenhuma nova consulta executada.";
  }
 }
 return none;
}
module.exports={reviewIntent,reviewTask,recallIntent,recallTask};
