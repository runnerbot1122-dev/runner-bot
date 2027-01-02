"use strict";
// A bounded local fast path for explicitly sequenced reviewed commands.
// No model-generated names, shell, arbitrary code or alternate recipient.
const MAX_STEPS=6;
const SAFE=new Set(["query_weather","lookup_ddd","lookup_encyclopedia","search_movies","latest_news","make_text_sticker","generate_qr","make_nickname","color_palette","bar_chart","translate_text","speak_text","show_download_menu","show_games_menu","show_utilities_menu","bot_ping","show_menu","show_ai_menu","show_bot_info","roll_dice","flip_coin","random_joke","random_phrase","random_advice","motivation","calculate","multiplication_table","query_hosting","query_github","check_update","check_code_syntax","inspect_code"]);
// Only explicit references to the immediately preceding numeric step.
// No free-form expressions, guessing a value, or selecting an older receipt.
function dependentArithmetic(part,previousIndex){
 const s=part.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/[.!?]+$/u,"").trim();
 const m=/^(multiplique|divida|some) (?:o )?(?:resultado|valor)(?: anterior)? (por|com) ([0-9]{1,9}(?:[.,][0-9]{1,6})?)$/u.exec(s);
 if(m&&((m[1]==="some"&&m[2]==="com")||(m[1]!=="some"&&m[2]==="por"))){
  const op={multiplique:"*",divida:"/",some:"+"}[m[1]];
  return {name:"calculate",arguments:{expression:"$"+previousIndex+op+m[3].replace(",",".")}};
 }
 const n=/^(some|adicione|subtraia) ([0-9]{1,9}(?:[.,][0-9]{1,6})?) (ao|do) (?:resultado|valor)(?: anterior)?$/u.exec(s);
 if(!n||(n[1]==="subtraia"?n[3]!=="do":n[3]!=="ao"))return null;
 return {name:"calculate",arguments:{expression:"$"+previousIndex+(n[1]==="subtraia"?"-":"+")+n[2].replace(",",".")}};
}
function resolveSequence(ctx,registry,botName,{directCall,resolveIntent,text=ctx?.text}){
 if(typeof text!=="string"||!text.trim()||text.length>1200||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069`"“”]/u.test(text))return null;
 const normalized=text.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 if(/\b(?:nao|nunca|jamais|exemplo|simulacao|simule|finja|hipotetico)\b/u.test(normalized))return null;
 // Explicit ordering only; do not split free prose on a plain "e".
 const parts=text.trim().split(/(?:,?\s+e\s+(?:depois|ent[aã]o|em seguida|na sequ[eê]ncia)\s+|,\s*(?:depois|ent[aã]o|em seguida|na sequ[eê]ncia|por fim)\s+)/iu);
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
 const steps=[first,...parts.slice(1).map((part,i)=>dependentArithmetic(part,i+1)||parse(part))];
 const seen=new Set();
 for(const [index,step] of steps.entries()){
  if(!step||!SAFE.has(step.name))return {invalid:true};
  const key=JSON.stringify([step.name,Object.keys(step.arguments).sort().map(k=>[k,step.arguments[k]])]);
  if(seen.has(key))return {invalid:true};
  seen.add(key);
  try{
   const spec=require("./aiPlanDependencies").dependencySpec(step,steps,index);
   registry.validateRequest(ctx,spec?{name:"calculate",arguments:{expression:"1"}}:step);
  }catch{return {invalid:true};}
 }
 return {steps};
}
// A reply to the bot is often just how the user addresses it in a group.
// Only independently parsed, harmless native operations qualify; quoted
// content cannot contribute commands, arguments or authorization.
const QUOTED_SAFE=new Set(["bot_ping","show_menu","show_ai_menu","show_bot_info","roll_dice","flip_coin","calculate","multiplication_table"]);
function resolveQuotedSequence(ctx,registry,botName,{directCall,resolveIntent}){
 if(ctx?.naturalOwnerVerified!==true||!require("./aiOwnerChatAccess").allowedOwnerChat(ctx)||ctx.isCommand||ctx.isInternal)return null;
 const m=ctx.message?.message,info=require("./aiOrdinaryContext").contextNode(m,{textOnly:true});
 if(!info?.quotedMessage||typeof m?.extendedTextMessage?.text!=="string"||typeof ctx.text!=="string"||m.extendedTextMessage.text.trim()!==ctx.text.trim())return null;
 if(!require("./aiLocalVoiceReply").quotedBotText(ctx))return null;
 const sequence=resolveSequence(ctx,registry,botName,{directCall,resolveIntent});
 if(sequence?.invalid)return sequence;
 if(sequence)return sequence.steps?.every(s=>QUOTED_SAFE.has(s.name))?sequence:null;
 // A verified reply to the bot can address a single independently parsed utility.
 // The quoted body never supplies commands or arguments.
 const step=directCall(ctx.text,botName)||resolveIntent(ctx.text,botName);
 if(!step||!QUOTED_SAFE.has(step.name))return null;
 try{registry.validateRequest(ctx,step);}catch{return {invalid:true};}
 return {steps:[step]};
}
module.exports={resolveSequence,resolveQuotedSequence,MAX_STEPS};
