"use strict";
// Decide presentation independently of the model. Inputs are already validated
// informational plans; no tool calls, SDK imports or recipient selection.
function preference(text){
 if(typeof text!=="string"||text.length>1200)return null;
 const s=text.trim().normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
 // Only explicit positive format suffixes. Quoted or conflicting instructions
 // are not treated as reliable presentation requests.
 if(/["\x60]|(?:\b(?:nao|sem|evite)\b)/u.test(s))return null;
 const matches=[["quick",/\bcom botoes(?: interativos)?[?!. ]*$/u],["list",/\bem (?:formato de )?lista interativa[?!. ]*$/u],["carousel",/\bem carrossel[?!. ]*$/u],["text",/\b(?:em (?:formato de )?texto|so em texto)[?!. ]*$/u]];
 return matches.find(([,pattern])=>pattern.test(s))?.[0]??null;
}
function compose(plan,request,{validate,flatten}){
 const p=validate(JSON.stringify(plan));
 if(!p)return null;
 const desired=preference(request);
 // A plain answer may be a refusal or a clarification: never convert it into
 // synthetic selectable choices.
 if(p.format==="text")return {kind:"text",text:p.text,reason:"plain_answer"};
 if(p.format==="carousel"){
  if(desired==="text"||desired==="list"||desired==="quick"){
   // Carousel asset explanations come from the local capability catalog,
   // not generated labels or arbitrary URLs.
   const {CAPABILITIES}=require("./aiRichMenu");
   const choices=p.assets.map(a=>CAPABILITIES[a]);
   if(choices.some(x=>!x))return null;
   const list=validate(JSON.stringify({format:"list",text:p.text,options:choices}));
   if(!list)return null;
   return compose(list,request,{validate,flatten});
  }
  return {kind:"interactive",plan:p,reason:"local_carousel"};
 }
 if(desired==="text")return {kind:"text",text:flatten(p),reason:"explicit_text"};
 if(desired==="carousel")return {kind:"text",text:"O carrossel está disponível para os recursos da IA; vou apresentar estas opções em texto.\n\n"+flatten(p),reason:"unsupported_carousel"};
 const count=p.options.length;
 if(desired==="quick"&&count>3)return {kind:"text",text:"Os botões aceitam até três opções. Mantive todas as "+count+" opções em texto.\n\n"+flatten(p),reason:"button_limit"};
 // Explicit formats take priority. For automatic choices, prefer the list
 // when descriptions contain meaningful additional context or labels are long.
 const format=desired==="quick"||desired==="list"?desired:
  count>3||p.options.some(o=>Buffer.byteLength(o.label)>36||Buffer.byteLength(o.description)>65)?"list":"quick";
 const result=validate(JSON.stringify({...p,format}));
 return result?{kind:"interactive",plan:result,reason:desired?"explicit_format":"automatic_format"}:null;
}
module.exports={preference,compose};
