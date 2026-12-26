"use strict";
// Ephemeral read-only diagnostic mission receipts. No raw tool output or credentials.
const {scopeFor}=require("./aiMemory");
const {allowed}=require("./aiDeveloperInspector");
const TTL=10*60*1000,MAX=200;
function authorized(ctx){
 return allowed(ctx)&&ctx.sender===ctx.chat&&ctx.naturalOwnerVerified===true&&
 typeof ctx.message?.key?.id==="string"&&!!ctx.message.key.id&&!ctx.isInternal;
}
function statusRequest(text){
 return typeof text==="string"&&/^(?:status (?:do|da) (?:último |ultimo )?(?:diagnóstico|diagnostico|missão|missao)|(?:mostre|mostra|qual foi) (?:o )?resultado do (?:último |ultimo )?diagnóstico|(?:o que|quais etapas) (?:foi|foram) (?:verificado|verificadas|concluídas|concluidas) no diagnóstico)[?!. ]*$/iu.test(text.trim());
}

function missionQuery(text){
 if(statusRequest(text))return "all";
 if(typeof text!=="string"||text.length>180)return null;
 const s=text.trim().normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/\s+/g," ").replace(/[?!.]+$/,"");
 if(/^(?:quais (?:etapas|consultas) (?:falharam|deram erro)|o que falhou|quais problemas foram encontrados) (?:no|na) (?:ultimo |ultima )?(?:diagnostico|missao)$/.test(s))return "findings";
 if(/^(?:o que (?:falta|ficou pendente)|quais (?:etapas|consultas) (?:faltam|ficaram pendentes|nao foram confirmadas)) (?:no|na) (?:ultimo |ultima )?(?:diagnostico|missao)$/.test(s))return "pending";
 if(/^(?:qual (?:e )?o proximo passo|quais (?:sao )?os proximos passos) (?:do|da) (?:ultimo |ultima )?(?:diagnostico|missao)$/.test(s))return "next";
 return null;
}

function recoveryRequest(text){
 if(typeof text!=="string"||text.length>180)return false;
 const s=text.trim().normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/\s+/g," ").replace(/[?!.]+$/,"");
 return /^(?:repita|refaca|retome|verifique novamente) (?:apenas |somente )?(?:as )?(?:consultas|etapas) (?:pendentes|nao confirmadas) (?:do|da) (?:ultimo |ultima )?(?:diagnostico|missao)$/.test(s);
}
function createMissionReceipts({now=Date.now}={}){
 const records=new Map();
 function prune(){for(const [k,r] of records)if(r.expires<=now())records.delete(k);}
 function begin(ctx,steps,{ids=null}={}){
  if(!authorized(ctx)||!Array.isArray(steps)||!steps.length||steps.length>4)return null;
  prune();const k=scopeFor(ctx).key;
  if(!records.has(k)&&records.size>=MAX)records.delete(records.keys().next().value);
  const safeIds=Array.isArray(ids)&&ids.length===steps.length&&ids.every(x=>typeof x==="string")?[...ids]:null;
  const r={key:k,expires:now()+TTL,active:true,origin:ctx.message.key.id,recovered:false,ids:safeIds,steps:steps.map(s=>({label:s.label,status:"pending"}))};
  records.set(k,r);return r;
 }
 function mark(r,i,status){
  if(!r||records.get(r.key)!==r||r.expires<=now()||!r.active||!r.steps[i]||r.steps[i].status!=="pending"||!["checked","finding","unconfirmed"].includes(status))return false;
  r.steps[i].status=status;return true;
 }
 function finish(r){if(r&&records.get(r.key)===r){r.active=false;r.expires=now()+TTL;}}
 function recover(ctx,catalog){
  if(!authorized(ctx)||!recoveryRequest(ctx.text)||ctx.isCommand)return {code:"forbidden"};
  prune();const r=records.get(scopeFor(ctx).key);
  if(!r||!r.ids)return {code:"missing"};
  if(r.active)return {code:"busy"};
  if(r.recovered||r.origin===ctx.message.key.id)return {code:"used"};
  const indices=r.steps.flatMap((s,i)=>s.status==="unconfirmed"||s.status==="pending"?[i]:[]);
  if(!indices.length)return {code:"complete"};
  let steps;
  try{steps=require("./aiToolSelection").validateSelection({steps:indices.map(i=>r.ids[i])},catalog);}
  catch{return {code:"unavailable"};}
  if(steps.some((s,i)=>s.label!==r.steps[indices[i]].label))return {code:"unavailable"};
  r.active=true;r.recovered=true;
  for(const i of indices)r.steps[i].status="pending";
  return {record:r,steps,indices};
 }
 function clear(ctx){try{records.delete(scopeFor(ctx).key);}catch{}}
 function snapshot(ctx){
  if(!authorized(ctx))return null;
  prune();const r=records.get(scopeFor(ctx).key);
  if(!r)return null;
  return {active:r.active,steps:r.steps.map(s=>({label:s.label,status:s.status}))};
 }
 function report(ctx,view="all"){
  if(!["all","findings","pending","next"].includes(view))return null;
  if(!authorized(ctx))return null;
  prune();const r=records.get(scopeFor(ctx).key);
  if(!r)return "Nenhum diagnóstico recente nesta conversa.";
  const findings=r.steps.filter(s=>s.status==="finding");
  const pending=r.steps.filter(s=>s.status==="pending"||s.status==="unconfirmed");
  if(view==="findings")return [findings.length?"Falhas de sintaxe observadas:":"Nenhuma falha de sintaxe foi observada nas consultas confirmadas.",...findings.map(s=>"- "+s.label),...(pending.length?["Há "+pending.length+" consulta(s) ainda sem resultado confirmado. Isso não é prova de falha."]:[])].join("\n");
  if(view==="pending")return pending.length?["Consultas ainda sem resultado confirmado:",...pending.map(s=>"- "+s.label+(s.status==="unconfirmed"?" — sem confirmação":" — não concluída")),"Não foram repetidas automaticamente."].join("\n"):"Todas as consultas planejadas têm resultado confirmado; isso não comprova a saúde geral do bot.";
  if(view==="next")return [r.active?"O diagnóstico ainda está em andamento.":"Próximos passos sugeridos:",...(!r.active&&findings.length?findings.map(s=>"- Revisar a falha de sintaxe observada em "+s.label+"."):[]),...(!r.active&&pending.length?pending.map(s=>"- Conferir a disponibilidade e o resultado de "+s.label+" antes de decidir uma nova consulta."):[]),...(!r.active&&!findings.length&&!pending.length?["- Se precisar de uma avaliação mais ampla, peça outro diagnóstico específico."]:[]),"Nenhuma ferramenta foi executada por esta resposta."].join("\n");
  const known=r.steps.filter(s=>s.status==="checked"||s.status==="finding").length;
  const labels={pending:"não concluída",checked:"consulta confirmada",finding:"falha de sintaxe observada",unconfirmed:"sem confirmação"};
  return [r.active?"Diagnóstico em andamento":"Último diagnóstico",known+"/"+r.steps.length+" consultas com resultado confirmado.",...r.steps.map((s,i)=>(i+1)+". "+s.label+" — "+labels[s.status]),"Consultas somente leitura. Resultado confirmado não significa que todo o bot está saudável. Nenhuma correção ou reexecução automática."].join("\n");
 }
 return {begin,mark,finish,clear,report,recover,snapshot};
}
module.exports={createMissionReceipts,missionReceipts:createMissionReceipts(),statusRequest,missionQuery,recoveryRequest,TTL};
