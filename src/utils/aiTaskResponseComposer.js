"use strict";
// Render only reviewed local receipts. No model call, raw command output,
// recipient details or assumption that a device received a message.
const {taskSummary}=require("./aiTaskLedger");
const {validateResult,validateFailure}=require("./aiToolResult");
function composeTaskResponse(steps,receipts,{canResume=false}={}){
 const observed=steps.map((step,i)=>{
  const receipt=receipts[i];
  if(!receipt||receipt.name!==step.name)return {name:step.name,status:"pending"};
  const status=["completed","handled_error","unconfirmed","blocked"].includes(receipt.status)?receipt.status:"unconfirmed";
  const result=status==="completed"?validateResult(step.name,receipt.result):null;
  const reason=status==="handled_error"||status==="blocked"?validateFailure(receipt.reason):null;
  return {name:step.name,status,...(result?{result}:{}),...(reason?{reason}:{})};
 });
 const done=observed.filter(s=>s.status==="completed").length;
 const problem=observed.find(s=>s.status!=="completed");
 const complete=done===observed.length;
 const summary=taskSummary({state:complete?"completed":"interrupted",steps:observed});
 if(complete)return summary+"\nConclusões registradas pelo executor.";
 const reason=problem?.status==="blocked"
  ?(observed.slice(observed.indexOf(problem)+1).some(s=>s.status!=="pending")?"Uma etapa foi bloqueada; as etapas posteriores registradas acima foram reavaliadas.":"A próxima etapa não foi executada: faltou um resultado válido ou a validação falhou.")
  :problem?.status==="handled_error"
  ?(observed.slice(observed.indexOf(problem)+1).some(s=>s.status!=="pending")?"Uma etapa falhou; o agente reavaliou e executou as etapas posteriores registradas acima.":"O comando informou uma falha. As etapas restantes não foram iniciadas.")
  :problem?.status==="unconfirmed"
  ?"Não consegui confirmar a execução dessa etapa. Não vou repeti-la automaticamente."
  :"Ainda não há confirmação das etapas restantes.";
 return summary+"\n"+reason+(canResume&&problem?.status==="blocked"?"\nVocê pode dizer \"retome a tarefa\" em até 5 minutos, após resolver o impedimento. As etapas concluídas não serão repetidas.":"");
}
module.exports={composeTaskResponse};
