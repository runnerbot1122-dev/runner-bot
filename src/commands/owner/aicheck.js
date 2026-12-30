"use strict";
const {allowedOwnerChat}=require("../../utils/aiOwnerChatAccess");
const {ask}=require("../../utils/aiProviders");
const {safeCode}=require("../../utils/aiResponseRecovery");
const {sendRichTable}=require("../../utils/aiRichTable");
const PROVIDERS=Object.freeze([["gemini","GEMINI_API_KEY"],["openrouter","OPENROUTER_API_KEY"],["nvidia","NVIDIA_API_KEY"],["groq","GROQ_API_KEY"],["claude","ANTHROPIC_API_KEY"]]);
const LABELS=Object.freeze({timeout:"Timeout",rate_limit:"Rate limit",unauthorized:"Autenticação recusada",not_configured:"Não configurado",model_not_found:"Modelo indisponível",upstream_error:"Erro do provedor",invalid_request:"Pedido recusado",empty_response:"Resposta vazia",incomplete_response:"Resposta incompleta",output_limit:"Resposta excedida"});
function createCheck({generate=ask,env=process.env,send=sendRichTable,now=Date.now,allowed=allowedOwnerChat,health=require("../../utils/aiProviderHealth").health}={}){
 let running=false,lastStart=-Infinity;
 return {name:["aicheck","checkai"],description:"Testa os provedores de IA com uma consulta real",async execute(ctx){
  if(!allowed(ctx)||ctx.isInternal||ctx.aiToolCall===true){await ctx.reply("Comando exclusivo do dono.");return {ok:false};}
  if(ctx.args?.length){await ctx.reply("Use "+ctx.prefix+"aicheck sem argumentos.");return {ok:false};}
  if(running||now()-lastStart<30000){await ctx.reply("Diagnóstico em andamento ou executado recentemente.");return {ok:false};}
  running=true;lastStart=now();
  try{
   const rows=await Promise.all(PROVIDERS.map(async([provider,key])=>{
    if(typeof env[key]!=="string"||!env[key].trim())return [provider,"Não configurado","—"];
    const start=now();
    let status;
    try{
     const result=await generate(provider,[{role:"user",content:"Responda apenas OK."}],{timeoutMs:12000});
     status=typeof result?.text==="string"&&result.text.trim()?"Respondeu":"Resposta vazia";
     health.recordProbe(provider,status==="Respondeu"?null:{code:"empty_response"});
    }catch(error){
     health.recordProbe(provider,error);
     status=LABELS[safeCode(error)]||"Falha na consulta";
     const code=error?.status;
     if(Number.isInteger(code)&&code>=400&&code<=599)status+=" (HTTP "+code+")";
     const reason=require("../../utils/aiProviderErrorReason").safeReason(error?.providerReason);
     if(reason)status+=" / "+reason;
    }
    return [provider,status,Math.max(0,Math.round(now()-start))+" ms"];
   }));
   await send(ctx,{title:"AI Provider Check",headers:["Provider","Status","Latency"],rows});
   return {ok:true};
  }finally{running=false;}
 }};
}
module.exports=createCheck();
module.exports.createCheck=createCheck;
