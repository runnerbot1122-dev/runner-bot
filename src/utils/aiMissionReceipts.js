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
function createMissionReceipts({now=Date.now}={}){
 const records=new Map();
 function prune(){for(const [k,r] of records)if(r.expires<=now())records.delete(k);}
 function begin(ctx,steps){
  if(!authorized(ctx)||!Array.isArray(steps)||!steps.length||steps.length>4)return null;
  prune();const k=scopeFor(ctx).key;
  if(!records.has(k)&&records.size>=MAX)records.delete(records.keys().next().value);
  const r={key:k,expires:now()+TTL,active:true,steps:steps.map(s=>({label:s.label,status:"pending"}))};
  records.set(k,r);return r;
 }
 function mark(r,i,status){
  if(!r||records.get(r.key)!==r||r.expires<=now()||!r.active||!r.steps[i]||r.steps[i].status!=="pending"||!["checked","finding","unconfirmed"].includes(status))return false;
  r.steps[i].status=status;return true;
 }
 function finish(r){if(r&&records.get(r.key)===r){r.active=false;r.expires=now()+TTL;}}
 function clear(ctx){try{records.delete(scopeFor(ctx).key);}catch{}}
 function report(ctx){
  if(!authorized(ctx))return null;
  prune();const r=records.get(scopeFor(ctx).key);
  if(!r)return "Nenhum diagnóstico recente nesta conversa.";
  const known=r.steps.filter(s=>s.status==="checked"||s.status==="finding").length;
  const labels={pending:"não concluída",checked:"consulta confirmada",finding:"falha de sintaxe observada",unconfirmed:"sem confirmação"};
  return [r.active?"Diagnóstico em andamento":"Último diagnóstico",known+"/"+r.steps.length+" consultas com resultado confirmado.",...r.steps.map((s,i)=>(i+1)+". "+s.label+" — "+labels[s.status]),"Consultas somente leitura. Resultado confirmado não significa que todo o bot está saudável. Nenhuma correção ou reexecução automática."].join("\n");
 }
 return {begin,mark,finish,clear,report};
}
module.exports={createMissionReceipts,missionReceipts:createMissionReceipts(),statusRequest,TTL};
