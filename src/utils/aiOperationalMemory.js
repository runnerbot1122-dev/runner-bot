"use strict";
// Operational observations are bounded, advisory and derived from native
// receipts, never model-authored instructions or user-supplied command output.
const STATUSES=["completed","handled_error","unconfirmed","blocked"];
const MAX_HINTS=12;
function operationalIntent(text){
 if(typeof text!=="string"||text.length>160)return null;
 const s=text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/[?!.]+$/,"");
 if(/^(?:historico operacional|memoria operacional|relatorio (?:operacional|de ferramentas)|(?:mostre|mostra|liste|lista) (?:o )?historico (?:operacional|de ferramentas))$/.test(s))return "all";
 if(/^(?:quais ferramentas falharam|quais comandos falharam|(?:mostre|mostra|liste|lista) (?:as )?falhas (?:do agent|das ferramentas))$/.test(s))return "failures";
 return null;
}
function collectStats(tasks,allowed){
 const permitted=new Set(allowed.filter(x=>typeof x==="string"&&/^[a-z][a-z0-9_]{0,63}$/.test(x)));
 const records=new Map();
 for(const task of tasks){
  if(task.discard)continue;
  for(const step of task.steps.slice(task.inheritedPrefix||0)){
   if(!permitted.has(step.name)||!STATUSES.includes(step.status))continue;
   const prior=records.get(step.name)||{name:step.name,completed:0,handled_error:0,unconfirmed:0,blocked:0,last:null};
   prior[step.status]++;
   prior.last=step.status;
   // Preserve order of most recent observed occurrence.
   records.delete(step.name);records.set(step.name,prior);
  }
 }
 return [...records.values()].reverse();
}
function planningHints(stats,declarations){
 const allowed=new Set(declarations.map(d=>d.name));
 if(!Array.isArray(stats))return [];
 return stats.filter(s=>s&&allowed.has(s.name)&&STATUSES.includes(s.last)&&STATUSES.every(k=>Number.isInteger(s[k])&&s[k]>=0&&s[k]<=96)).slice(0,MAX_HINTS).map(s=>({name:s.name,completed:s.completed,handled_error:s.handled_error,unconfirmed:s.unconfirmed,blocked:s.blocked,last:s.last}));
}
function report(stats,kind){
 const relevant=kind==="failures"?stats.filter(s=>s.handled_error+s.unconfirmed+s.blocked>0):stats;
 if(!relevant.length)return kind==="failures"?"Não encontrei falhas recentes nas ferramentas disponíveis neste chat.":"Não há registros operacionais recentes das ferramentas disponíveis neste chat.";
 return "Memória operacional — registros recentes deste chat (até 30 minutos):\n"+relevant.map(s=>"- "+s.name+": "+s.completed+" concluída(s), "+s.handled_error+" falha(s), "+s.unconfirmed+" não confirmada(s), "+s.blocked+" bloqueada(s). Último estado: "+({completed:"concluída",handled_error:"falhou",unconfirmed:"não confirmada",blocked:"bloqueada antes da execução"}[s.last])+".").join("\n")+"\n\nDados observados pelo executor; não comprovam recebimento no dispositivo. Não alteram permissões nem autorizam repetir operações.";
}
module.exports={operationalIntent,collectStats,planningHints,report};
