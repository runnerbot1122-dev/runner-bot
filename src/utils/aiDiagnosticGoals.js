"use strict";
// Goal profiles map explicit read-only requests to a bounded, reviewed tool catalog.
// No model-produced commands, arbitrary targets, credentials, or writes.
function normalize(s){return String(s||"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/\s+/g," ").trim();}
const profiles=Object.freeze({
 performance:Object.freeze({label:"Investigar desempenho",steps:Object.freeze(["hosting_resources","hosting_status","hosting_version"]),limit:"Uma leitura pontual não comprova a causa da lentidão nem um vazamento de memória."}),
 release:Object.freeze({label:"Avaliar atualização",steps:Object.freeze(["hosting_version","github_commits","github_ci","update"]),limit:"Consultas a commits e CI não autorizam uma atualização nem comprovam que todos os testes do candidato passaram."}),
 repository:Object.freeze({label:"Investigar estado do repositório",steps:Object.freeze(["github_repo","github_commits","github_branches","github_ci"]),limit:"Os registros recentes não representam uma auditoria completa do código."}),
});
function resolveGoal(text,botName=""){
 if(typeof text!=="string"||Buffer.byteLength(text)>300||/[\u0000-\u001f\u007f]/u.test(text))return null;
 let t=normalize(text).replace(/^(?:ei|oi|opa|e ai|fala)[ ,!:\-]+/,"");
 const name=normalize(botName);
 if(name&&t.startsWith(name)&&/^[ ,!:\-]/.test(t.slice(name.length)))t=t.slice(name.length).replace(/^[ ,!:\-]+/,"");
 t=t.replace(/[?!.]+$/,"").trim();
 const prefix=/^(?:planeje|planeja|monte um plano para|mostre um plano para|prepare um plano para)\s+/.exec(t);
 const preview=Boolean(prefix);
 if(prefix)t=t.slice(prefix[0].length);
 let id=null,profile=null;
 if(/^(?:investigue|investiga|investigar|descubra|descobrir|analise|analisar) (?:por que |porque )?(?:(?:o|meu) bot|(?:o|meu) servidor) (?:esta lento|esta travando|esta demorando|esta com lentidao)$/.test(t)
 ||/^(?:diagnostico|diagnosticar|investigar|investigue|analise|analisar) (?:de |do |da |o )?(?:desempenho|lentidao) (?:do bot|do servidor)$/.test(t))id="performance";
 else if(/^(?:avalie|avalia|avaliar|verifique|verificar|investigue|investigar) (?:se )?(?:a |uma )?atualizacao (?:esta pronta|esta pronta para deploy|esta pronta para publicar|do bot|disponivel)$/.test(t))id="release";
 else if(/^(?:investigue|investiga|investigar|analise|analisar|avalie|avaliar) (?:o )?estado (?:do github|do repositorio)$/.test(t))id="repository";
 else {
  const m=/^(?:diagnostico|diagnosticar|investigue|investiga|investigar|analise|analisar) (?:do |de |o )?(?:comando )?(ping|menuia|menu|fig)$/.exec(t);
  if(m){id="command";profile={label:"Investigar comando "+m[1],steps:["inspect_"+m[1],"syntax_"+m[1]],limit:"Inspeção estática e verificação de sintaxe não comprovam que o comando funciona no WhatsApp."};}
 }
 if(!id)return null;
 profile=profile||profiles[id];
 return {id,preview,label:profile.label,steps:[...profile.steps],limit:profile.limit};
}
function previewGoal(goal,steps){
 return ["Plano de diagnóstico — "+goal.label,...steps.map((s,i)=>(i+1)+". "+s.label),"Somente leitura. Nenhuma consulta executada.",goal.limit].join("\n");
}
module.exports={resolveGoal,previewGoal};
