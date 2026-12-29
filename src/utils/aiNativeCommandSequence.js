"use strict";
// A bounded local fast path for explicitly sequenced reviewed commands.
// No model-generated names, shell, arbitrary code or alternate recipient.
const MAX_STEPS=6;
const SAFE=new Set(["bot_ping","show_menu","show_ai_menu","show_bot_info","roll_dice","flip_coin","random_joke","random_phrase","random_advice","motivation","calculate","multiplication_table","query_hosting","query_github","check_update","check_code_syntax","inspect_code"]);
function resolveSequence(ctx,registry,botName,{directCall,resolveIntent,text=ctx?.text}){
 if(typeof text!=="string"||!text.trim()||text.length>1200||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069`"“”]/u.test(text))return null;
 const normalized=text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 if(/\b(?:nao|nunca|jamais|exemplo|simulacao|simule|finja|hipotetico)\b/u.test(normalized))return null;
 // Explicit ordering only; do not split free prose on a plain "e".
 const parts=text.trim().split(/(?:,?\s+e\s+(?:depois|ent[aã]o)\s+|,\s*(?:depois|ent[aã]o)\s+)/iu);
 if(parts.length<2)return null;
 const discovery=require("./aiCommandDiscovery");
 const catalog=registry.catalog(ctx);
 const parse=part=>{
  const req=discovery.request(part,botName);
  if(req?.kind==="execute"){
   const matches=catalog.filter(t=>t.aliases.includes(req.alias));
   if(matches.length!==1||!SAFE.has(matches[0].name))return null;
   const args=discovery.argumentsFor(matches[0],req.args);
   return args?{name:matches[0].name,arguments:args}:null;
  }
  return directCall(part,botName)||resolveIntent(part,botName);
 };
 const first=parse(parts[0]);
 // A conversational first clause must still go through the ordinary planner.
 if(!first||!SAFE.has(first.name))return null;
 if(parts.length>MAX_STEPS)return {invalid:true};
 const steps=[first,...parts.slice(1).map(parse)];
 const seen=new Set();
 for(const step of steps){
  if(!step||!SAFE.has(step.name))return {invalid:true};
  const key=JSON.stringify([step.name,Object.keys(step.arguments).sort().map(k=>[k,step.arguments[k]])]);
  if(seen.has(key))return {invalid:true};
  seen.add(key);
  try{registry.validateRequest(ctx,step);}catch{return {invalid:true};}
 }
 return {steps};
}
module.exports={resolveSequence,MAX_STEPS};
