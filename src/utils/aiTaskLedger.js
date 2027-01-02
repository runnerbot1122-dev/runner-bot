"use strict";
// Ephemeral execution receipts: tool identifiers, observed outcomes and reviewed scalar values.
// Never store model prompts, command output or message contents. A separate,
// short-lived checkpoint may retain only reviewed local arithmetic/empty arguments.
const {scopeFor}=require("./aiMemory");
const {validateResult,resultLabel,validateFailure,failureLabel}=require("./aiToolResult");
const TTL=30*60*1000, MAX_SCOPES=250, MAX_EVENTS=16;
function createTaskLedger({now=Date.now}={}){
 const scopes=new Map();
 function scope(ctx,create=false){
  const key=scopeFor(ctx).key,t=now();
  for(const [id,record] of scopes)if(!record.tasks.some(x=>x.state==="running")&&record.expires<=t)scopes.delete(id);
  let record=scopes.get(key);
  if(!record&&create){
   if(scopes.size>=MAX_SCOPES){
    const idle=[...scopes].find(([,v])=>!v.tasks.some(x=>x.state==="running"));
    if(!idle)throw Error("task_capacity");
    scopes.delete(idle[0]);
   }
   record={tasks:[],expires:t+TTL};scopes.set(key,record);
  }
  if(record)record.tasks=record.tasks.filter(x=>x.state==="running"||x.expires>t);
  return record;
 }
 const publicTask=t=>t?{state:t.state,steps:t.steps.map(s=>({...s,...(s.result?{result:{...s.result}}:{})}))}:null;
 function begin(ctx,steps){
  const id=ctx.message?.key?.id;
  if(typeof id!=="string"||!id||id.length>128)throw Error("task_identity");
  const record=scope(ctx,true),prior=record.tasks.find(x=>x.id===id);
  if(prior)return {duplicate:true,task:publicTask(prior)};
  if(record.tasks.some(x=>x.state==="running"))throw Error("task_busy");
  const task={id,state:"running",expires:now()+TTL,steps:steps.map(s=>({name:s.name,status:"pending"}))};
  record.tasks=[...record.tasks,task].slice(-MAX_EVENTS);
  record.expires=now()+TTL;
  return {duplicate:false,task};
 }
 function step(ctx,task,index,status,result,reason){
  const record=scope(ctx);
  if(!record?.tasks.includes(task)||task.state!=="running"||task.steps[index]?.status!=="pending"||!["completed","handled_error","unconfirmed","blocked"].includes(status))throw Error("invalid_receipt");
  task.steps[index].status=status;
  const observed=status==="completed"?validateResult(task.steps[index].name,result):null;
  if(observed)task.steps[index].result=observed;
  const failure=status==="handled_error"||status==="blocked"?validateFailure(reason):null;
  if(failure)task.steps[index].reason=failure;
  if(status!=="completed")task.state="interrupted";
  else if(task.steps.every(x=>x.status!=="pending"))task.state=task.steps.every(x=>x.status==="completed")?"completed":"interrupted";
  task.expires=now()+TTL;record.expires=task.expires;
  if(task.discard&&task.state!=="running")record.tasks=record.tasks.filter(x=>x!==task);
 }
 function revise(ctx,task,count,steps){
  const record=scope(ctx);
  if(!record?.tasks.includes(task)||task.discard||!Number.isInteger(count)||count<1||
     !Array.isArray(steps)||steps.length<=count||steps.length>12||
     task.steps.slice(0,count).length!==count||
     task.steps.slice(0,count).some((s,i)=>s.name!==steps[i]?.name||!["completed","handled_error","blocked"].includes(s.status))||
     task.steps.slice(count).some(s=>s.status!=="pending")||
     steps.slice(count).some(s=>typeof s?.name!=="string"))return false;
  task.steps.splice(count,task.steps.length-count,...steps.slice(count).map(s=>({name:s.name,status:"pending"})));
  task.state="running";delete task.recovery;task.expires=now()+TTL;record.expires=task.expires;return true;
 }
 function checkpoint(ctx,task,steps){
  const record=scope(ctx),policy=require("./aiTaskRecovery");
  if(!record?.tasks.includes(task)||task.discard||task.state!=="interrupted"||!policy.recoverablePlan(steps)||steps.length!==task.steps.length||steps.some((s,i)=>s.name!==task.steps[i].name))return false;
  const index=task.steps.findIndex(s=>s.status!=="completed");
  if(index<0||task.steps[index]?.status!=="blocked"||task.steps.slice(index+1).some(s=>s.status!=="pending"))return false;
  task.recovery={steps:structuredClone(steps),expires:now()+policy.TTL};
  return true;
 }
 function recoveryTask(ctx){
  const task=scope(ctx)?.tasks.filter(x=>!x.discard).at(-1);
  if(!task||task.state!=="interrupted"||!task.recovery)return null;
  if(task.recovery.expires<=now()){delete task.recovery;return null;}
  const index=task.steps.findIndex(s=>s.status!=="completed");
  if(index<0||task.steps[index]?.status!=="blocked")return null;
  return {task,index};
 }
 function recovery(ctx){
  const r=recoveryTask(ctx);
  if(!r)return null;
  return {sourceId:r.task.id,index:r.index,steps:structuredClone(r.task.recovery.steps),receipts:publicTask(r.task).steps.slice(0,r.index)};
 }
 function resume(ctx,sourceId){
  const r=recoveryTask(ctx);
  if(!r||r.task.id!==sourceId)throw Error("recovery_unavailable");
  const prior=r.task,steps=prior.recovery.steps;
  const started=begin(ctx,steps);
  if(started.duplicate)return started;
  // Copy only observed completed receipts. The interrupted source is immutable.
  started.task.steps.splice(0,r.index,...publicTask(prior).steps.slice(0,r.index));
  started.task.inheritedPrefix=r.index;
  delete prior.recovery;
  return started;
 }
 function observations(ctx,allowed){return require("./aiOperationalMemory").collectStats(scope(ctx)?.tasks||[],allowed);}
 function lookup(ctx){return publicTask(scope(ctx)?.tasks.find(x=>x.id===ctx.message?.key?.id));}
 function latest(ctx){return publicTask(scope(ctx)?.tasks.filter(x=>!x.discard).at(-1));}
 function history(ctx){return (scope(ctx)?.tasks||[]).filter(x=>!x.discard).slice(-6).map(publicTask);}
 function clear(ctx){
  const key=scopeFor(ctx).key,record=scopes.get(key);
  if(!record)return;
  record.tasks=record.tasks.filter(x=>x.state==="running");
  for(const task of record.tasks)task.discard=true;
  if(!record.tasks.length)scopes.delete(key);
 }
 return {begin,step,revise,lookup,latest,history,clear,checkpoint,recovery,resume,observations};
}
function isTaskStatus(text,botName=""){
 const s=require("./aiLocalQueryText").localQueryText(text,botName);
 return /^(?:status (?:da tarefa|da ultima tarefa|do agent)|como (?:esta|ta|ficou) (?:a tarefa|a ultima tarefa|o ultimo pedido)|o que (?:voce|vc) (?:executou|fez) (?:agora|na ultima tarefa)|quais etapas (?:foram concluidas|faltam)|qual (?:e )?o resultado da (?:ultima )?tarefa)$/.test(s);
}
function taskSummary(task){
 if(!task)return "Ainda não tenho uma tarefa recente do Agent neste chat.";
 const done=task.steps.filter(x=>x.status==="completed").length;
 const title=task.state==="completed"?"Tarefa concluída":task.state==="running"?"Tarefa em andamento":"Tarefa interrompida";
 const labels={completed:"concluída",handled_error:"falhou",unconfirmed:"não confirmada",blocked:"bloqueada antes da execução",pending:"pendente"};
 return title+": "+done+"/"+task.steps.length+" etapas.\n"+task.steps.map((s,i)=>(i+1)+". "+s.name+" — "+labels[s.status]+(s.result?" ("+resultLabel(s.result)+")":"")+(s.reason&&failureLabel(s.reason)?" ("+failureLabel(s.reason)+")":"")).join("\n");
}
module.exports={createTaskLedger,isTaskStatus,taskSummary,TTL};
