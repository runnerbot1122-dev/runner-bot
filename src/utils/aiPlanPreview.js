"use strict";
// Optional dry-run plans for reviewed local utility tools only. No raw prompt,
// transcript, arbitrary code, credentials, private readers or admin changes.
const {scopeFor}=require("./aiMemory");
const {dependencySpec,requestedDependency}=require("./aiPlanDependencies");
const TTL=5*60*1000,MAX_SCOPES=100;
const SAFE=new Set(["show_menu","show_ai_menu","bot_ping","roll_dice","flip_coin","calculate","multiplication_table","random_joke","random_phrase","random_advice","motivation"]);
function previewIntent(text){
 if(typeof text!=="string"||text.length>1200||/[\u0000-\u001f\u007f-\u009f]/u.test(text))return null;
 const s=text.trim();
 const start=/^(?:planeje sem executar|monte um plano sem executar|pr[eé]via do plano|dry run)\s*:\s*(.{1,1000})$/iu.exec(s);
 if(start)return {kind:"prepare",goal:start[1].trim()};
 if(/^(?:execute|executa|rode) (?:esse|este|o) plano(?: pendente| do agent)?[.!?]*$/iu.test(s))return {kind:"execute"};
 if(/^(?:mostre|mostra|veja) (?:o )?plano (?:pendente|do agent)[.!?]*$/iu.test(s))return {kind:"show"};
 if(/^(?:cancele|cancela|descarte) (?:o |esse |este )?plano(?: pendente| do agent)?[.!?]*$/iu.test(s))return {kind:"cancel"};
 return null;
}
function availableDeclarations(declarations){return declarations.filter(t=>SAFE.has(t.name));}
function validatePreview(ctx,registry,declarations,steps,dependencies){
 if(!Array.isArray(steps)||steps.length<1||steps.length>6)return false;
 let parsed;
 try{parsed=require("./aiPortableAgent").parsePlan(JSON.stringify({steps}));}catch{return false;}
 if(!parsed?.steps)return false;
 const allowed=new Set(availableDeclarations(declarations).map(t=>t.name));
 for(const [i,s] of steps.entries()){
  if(!allowed.has(s.name))return false;
  try{
   const spec=dependencySpec(s,steps,i);
   if(spec&&!dependencies)return false;
   registry.validateRequest(ctx,spec?{name:"calculate",arguments:{expression:"1"}}:s);
  }catch{return false;}
 }
 return true;
}
function createPreviewStore({now=Date.now}={}){
 const records=new Map();
 const prune=()=>{for(const [key,r] of records)if(r.expires<=now())records.delete(key);};
 function start(ctx){
  prune();const key=scopeFor(ctx).key,id=ctx.message?.key?.id;
  if(typeof id!=="string"||!id||id.length>128)throw Error("preview_identity");
  const existing=records.get(key);
  if(existing?.id===id&&existing.plan)return {duplicate:structuredClone(existing.plan)};
  if(!records.has(key)&&records.size>=MAX_SCOPES)records.delete(records.keys().next().value);
  const ticket={id,expires:now()+TTL,plan:null};records.set(key,ticket);return {ticket};
 }
 function save(ctx,ticket,steps,dependencies){
  prune();const key=scopeFor(ctx).key;
  if(records.get(key)!==ticket)return false;
  ticket.plan={steps:structuredClone(steps),dependencies:dependencies===true};
  ticket.expires=now()+TTL;
  return true;
 }
 function get(ctx){
  prune();const r=records.get(scopeFor(ctx).key);return r?.plan?structuredClone(r.plan):null;
 }
 function take(ctx){
  const plan=get(ctx);if(plan)records.delete(scopeFor(ctx).key);return plan;
 }
 function clear(ctx){return records.delete(scopeFor(ctx).key);}
 return {start,save,get,take,clear};
}
function describe(plan){
 return "Prévia do plano — nenhuma operação executada.\n"+plan.steps.map((s,i)=>(i+1)+". "+s.name+(Object.keys(s.arguments).length?" "+JSON.stringify(s.arguments):"")).join("\n")+"\n\nPara executar esta prévia, diga \"execute esse plano\". Para descartar, diga \"cancele o plano\". Validade: até 5 minutos.";
}
async function preparePreview(ctx,goal,{registry,declarations,plan,provider,store,observations,botName=""}){
 const reply=text=>({text,provider:"local",diagnostic:true});
 const started=store.start(ctx);
 if(started.duplicate)return reply(describe(started.duplicate));
 const catalog=availableDeclarations(declarations);
 if(!catalog.length||!require("./aiPortableAgent").actionRequest(goal))return reply("Não encontrei um pedido claro para as ferramentas locais da prévia. Nenhuma operação foi executada.");
 let result;
 try{
  // Use the real original context for preflight; only the parser sees the
  // goal substring. Preview remains read-only and retains its narrower catalog.
  const sequence=require("./aiNativeCommandSequence").resolveSequence(ctx,registry,botName,{
   text:goal,directCall:require("./aiFunctionCalling").directCall,resolveIntent:require("./aiSemanticRouter").resolveIntent
  });
  if(sequence?.invalid)return reply("Não consegui validar a sequência inteira para a prévia. Nenhuma operação foi executada.");
  result=sequence?.steps?{steps:sequence.steps}:await plan({messages:[{role:"system",content:"Prepare somente um plano informativo para as ferramentas disponíveis. Não substitua operações indisponíveis por outras nem afirme que algo foi executado."},{role:"user",content:goal}],declarations:catalog,provider,observations:require("./aiOperationalMemory").planningHints(observations,catalog)});
 }catch{return reply("Não consegui preparar a prévia agora. Nenhuma operação foi executada.");}
 const dependencies=requestedDependency(goal);
 if(!validatePreview(ctx,registry,catalog,result?.steps,dependencies))return reply("Não consegui validar um plano completo para esse pedido. Nenhuma operação foi executada.");
 if(!store.save(ctx,started.ticket,result.steps,dependencies))return reply("A prévia expirou ou foi descartada. Nenhuma operação foi executada.");
 return reply(describe({steps:result.steps,dependencies}));
}
const previewStore=createPreviewStore();
module.exports={previewIntent,createPreviewStore,previewStore,validatePreview,preparePreview,describe,TTL};
