"use strict";
// Local read-only diagnostic. Report only configuration presence, process-wide
// scheduling hints and scoped native receipts. Never expose env values, URLs,
// raw errors, transcripts or other users' task data.
const {allowed}=require("./aiDeveloperInspector");
const PROVIDERS=Object.freeze([["gemini","GEMINI_API_KEY"],["openrouter","OPENROUTER_API_KEY"],["nvidia","NVIDIA_API_KEY"],["groq","GROQ_API_KEY"],["claude","ANTHROPIC_API_KEY"]]);
function intent(text,botName=""){
 if(typeof text!=="string"||text.length>160||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return false;
 const normalize=s=>String(s||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim();
 let s=normalize(text).replace(/^(?:ei|oi|opa|fala)[ ,!:]+/,"");
 const name=normalize(botName);
 if(name&&s.startsWith(name)&&/^[ ,!:]/.test(s.slice(name.length)))s=s.slice(name.length).replace(/^[ ,!:]+/,"");
 return /^(?:(?:mostre|mostra|faca|faz) (?:o )?)?(?:autodiagnostico(?: da ia)?|diagnostico da ia|diagnostico dos provedores|status dos provedores(?: de ia)?|saude da ia)[?!.]*$/.test(s);
}
function createSelfDiagnostics({env=process.env,health=require("./aiProviderHealth").health}={}){
 return (ctx,{ledger,declarations=[],botName=""}={})=>{
  if(!intent(ctx?.text,botName))return null;
  // Use the original verified text only. Group requests receive no process info.
  if(!require("./aiPortableAgent").directOwner(ctx))return null;
  const reply=text=>({text,provider:"local",diagnostic:true});
  if(!allowed(ctx)||ctx.sender!==ctx.chat)return reply("O autodiagnóstico dos provedores está disponível no privado do dono.");
  let hints=null;
  try{const value=health.cooldowns();if(Array.isArray(value))hints=value;}catch{}
  const lines=["Autodiagnóstico local da IA","Configuração dos provedores (somente presença de chave):"];
  for(const [name,key] of PROVIDERS){
   const configured=typeof env[key]==="string"&&Boolean(env[key].trim());
   lines.push("- "+name+": "+(configured?(!hints?"configurado; sinais locais indisponíveis":hints.includes(name)?"configurado; prioridade temporariamente reduzida":"configurado; sem sinal ativo de cooldown"):"não configurado"));
  }
  lines.push("","Os sinais de cooldown são do processo e se referem ao fallback textual. Não constituem teste de conectividade, validade da chave ou disponibilidade do modelo.");
  try{
   const stats=ledger?.observations(ctx,declarations.map(d=>d.name))||[];
   const safe=require("./aiOperationalMemory").planningHints(stats,declarations);
   const count=key=>safe.reduce((n,s)=>n+s[key],0);
   lines.push("","Ferramentas deste chat (até 12 ferramentas com registros dos últimos 30 minutos): "+safe.length+" com registros; "+count("completed")+" concluídas, "+count("handled_error")+" falhas, "+count("unconfirmed")+" não confirmadas, "+count("blocked")+" bloqueadas.");
  }catch{lines.push("","Registros locais indisponíveis.");}
  lines.push("Nenhuma consulta externa, alteração ou repetição de comando foi realizada.");
  return reply(lines.join("\n"));
 };
}
const selfDiagnostics=createSelfDiagnostics();
module.exports={intent,createSelfDiagnostics,selfDiagnostics};
