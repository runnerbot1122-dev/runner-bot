"use strict";
// A missing argument is a typed conversational state, not a stored prompt or
// authorization to perform any other action. Only reviewed utility commands.
const {scopeFor}=require("./aiMemory");
const TTL=3*60*1000,MAX_SCOPES=100;
const prompts=Object.freeze({
 query_weather:"Qual cidade você quer consultar? Envie cidade: seguido do nome.",
 lookup_ddd:"Qual DDD você quer consultar? Envie os dois dígitos.",
 lookup_encyclopedia:"Qual assunto você quer pesquisar? Envie assunto: seguido do termo.",
 calculate:"Qual expressão você quer calcular? Exemplo: 12 + 3 * 4.",
 multiplication_table:"De qual número inteiro você quer a tabuada? Envie um número de -1000 a 1000.",
 choose_option:"Quais opções você quer que eu escolha? Envie de 2 a 10 opções separadas por |. Exemplo: opções: azul | verde.",
 color_palette:"Quais cores quer usar? Envie até seis códigos HEX. Exemplo: cores: #3498DB #123456.",
 bar_chart:"Quais dados devem aparecer no gráfico? Envie de 2 a 8 valores não negativos no formato dados: Jan=10 | Fev=25."
});
function clean(text,botName=""){
 if(typeof text!=="string"||text.length>900||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return "";
 const normalize=s=>s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/ +/g," ");
 let s=normalize(text).replace(/^(?:ei|oi|opa|fala)[ ,!:]+/,"");
 const name=normalize(String(botName||""));
 if(name&&s.startsWith(name)&&/^[ ,!:]/.test(s.slice(name.length)))s=s.slice(name.length).replace(/^[ ,!:]+/,"");
 return s.replace(/^por favor[, ]+/,"").replace(/[?!.]+$/,"").replace(/(?:,? por favor| pfv| pra mim| para mim)$/,"").trim();
}
function missingIntent(text,botName){
 const s=clean(text,botName);
 if(!s)return null;
 if(/^(?:(?:consulte|consulta|veja|verifique|mostre|quero saber) (?:o )?(?:clima|tempo)(?: de| em)?|(?:execute|executa|rode|use) (?:o )?comando (?:clima|tempo))$/.test(s))return "query_weather";
 if(/^(?:(?:consulte|consulta|verifique|mostre) (?:o )?ddd|(?:execute|executa|rode|use) (?:o )?comando ddd)$/.test(s))return "lookup_ddd";
 if(/^(?:(?:pesquise|pesquisa|busque|busca|procure|procura) (?:na )?(?:wikipedia|wiki)|(?:execute|executa|rode|use) (?:o )?comando (?:wiki|wikipedia))$/.test(s))return "lookup_encyclopedia";
 if(/^(?:(?:gere|gera|crie|cria|faca|faz|mostre) (?:uma |a )?paleta(?: de cores)?|(?:execute|executa|rode|use) (?:o )?comando paleta)$/.test(s))return "color_palette";
 if(/^(?:(?:gere|gera|crie|cria|faca|faz|mostre) (?:um |o )?grafico(?: de barras)?|(?:execute|executa|rode|use) (?:o )?comando grafico)$/.test(s))return "bar_chart";
 if(/^(?:calcule|calcula|calcular|(?:faca|faz) (?:uma )?conta|(?:execute|executa|rode|use) (?:o )?comando calc)$/.test(s))return "calculate";
 if(/^(?:(?:mostre|mostra|gere|gera|faca|faz|me de|quero) (?:a |uma )?tabuada(?: de| do)?|(?:execute|executa|rode|use) (?:o )?comando tabela)$/.test(s))return "multiplication_table";
 if(/^(?:(?:escolha|escolhe|sorteie|sorteia) (?:uma |a )?opcao|(?:execute|executa|rode|use) (?:o )?comando sorte)$/.test(s))return "choose_option";
 return null;
}
function cancellation(text){return /^(?:cancele|cancela|cancelar|descarte) (?:a |essa |esta )?(?:solicitacao|pergunta|operacao|clarificacao)$/.test(clean(text));}
function answerFor(name,text){
 if(!clean(text))return null;
 const raw=text.trim();
 if(name==="query_weather"){
  const match=/^cidade\s*:\s*(.{1,100})$/iu.exec(raw);
  return match?{name,arguments:{city:match[1].trim()}}:null;
 }
 if(name==="lookup_ddd"){
  const match=/^(?:ddd\s*:\s*)?(\d{2})$/iu.exec(raw);
  return match?{name,arguments:{code:match[1]}}:null;
 }
 if(name==="lookup_encyclopedia"){
  const match=/^assunto\s*:\s*(.{1,120})$/iu.exec(raw);
  return match?{name,arguments:{topic:match[1].trim()}}:null;
 }
 if(name==="calculate"){
  const match=/^(?:(?:express[aã]o|conta)\s*:\s*)?([0-9.,+\-*/×÷() ]{1,240})$/iu.exec(raw);
  return match?{name,arguments:{expression:match[1].trim()}}:null;
 }
 if(name==="multiplication_table"){
  const match=/^(?:(?:n[uú]mero\s*:\s*|do\s+|de\s+))?([-+]?\d{1,4})[.!]?$/iu.exec(raw);
  return match?{name,arguments:{number:match[1]}}:null;
 }
 if(name==="color_palette"){
  const match=/^cores\s*:\s*(.{1,100})$/iu.exec(raw);
  return match?{name,arguments:{colors:match[1].trim().split(/[ ,|]+/)}}:null;
 }
 if(name==="bar_chart"){
  const match=/^dados\s*:\s*(.{1,400})$/iu.exec(raw);
  return match?{name,arguments:{rows:match[1].split("|").map(x=>x.trim())}}:null;
 }
 if(name==="choose_option"){
  const match=/^op[cç][oõ]es\s*:\s*(.{1,810})$/iu.exec(raw);
  if(!match)return null;
  return {name,arguments:{options:match[1].split("|").map(x=>x.trim())}};
 }
 return null;
}
function createClarificationStore({now=Date.now}={}){
 const entries=new Map();
 function prune(){for(const [k,r] of entries)if(r.expires<=now())entries.delete(k);}
 function read(ctx){prune();return entries.get(scopeFor(ctx).key)||null;}
 function get(ctx){const r=read(ctx);return r?.pending?{name:r.name}:null;}
 function start(ctx,name){
  if(!Object.hasOwn(prompts,name))throw Error("clarification_tool");
  const id=ctx.message?.key?.id;
  if(typeof id!=="string"||!id||id.length>128)throw Error("clarification_identity");
  const prior=read(ctx),key=scopeFor(ctx).key;
  if(prior?.id===id)return prior.pending?"pending":"resolved";
  if(!entries.has(key)&&entries.size>=MAX_SCOPES)entries.delete(entries.keys().next().value);
  entries.set(key,{id,name,pending:true,expires:now()+TTL});return "pending";
 }
 function finish(ctx){const r=read(ctx);if(!r?.pending)return false;r.pending=false;return true;}
 function clear(ctx){return entries.delete(scopeFor(ctx).key);}
 return {get,start,finish,clear};
}
function eligible(ctx){
 if(!require("./aiPortableAgent").directOwner(ctx))return false;
 const info=ctx.message?.message?.extendedTextMessage?.contextInfo;
 return !info?.isForwarded&&!info?.forwardingScore&&!info?.expiration&&!info?.ephemeralSettingTimestamp&&!info?.stanzaId;
}
function shouldRoute(ctx,store,botName){
 if(!eligible(ctx))return false;
 if(missingIntent(ctx.text,botName))return true;
 const pending=store.get(ctx);
 return !!pending&&(cancellation(ctx.text)||!!answerFor(pending.name,ctx.text));
}
function resolve(ctx,registry,declarations,store,botName){
 if(!eligible(ctx))return null;
 const reply=text=>({reply:{text,provider:"local",diagnostic:true}});
 const missing=missingIntent(ctx.text,botName);
 const available=name=>declarations.some(x=>x.name===name);
 if(missing){
  if(!available(missing)){store.finish(ctx);return reply("Esse comando não está disponível neste chat.");}
  return reply(store.start(ctx,missing)==="resolved"?"Essa solicitação já foi encerrada. Faça um novo pedido se quiser.":prompts[missing]);
 }
 const pending=store.get(ctx);
 if(!pending)return null;
 if(cancellation(ctx.text)){store.finish(ctx);return reply("Solicitação cancelada. Nenhuma operação foi executada.");}
 const call=answerFor(pending.name,ctx.text);
 if(!call){store.finish(ctx);return null;}
 if(!available(pending.name)){store.finish(ctx);return reply("A ferramenta não está mais disponível. Nenhuma operação foi executada.");}
 try{registry.validateRequest(ctx,call);}
 catch{return reply("Esse valor não é válido. "+prompts[pending.name]);}
 store.finish(ctx);
 return {call};
}
const clarificationStore=createClarificationStore();
module.exports={missingIntent,answerFor,createClarificationStore,clarificationStore,eligible,shouldRoute,resolve,TTL};
