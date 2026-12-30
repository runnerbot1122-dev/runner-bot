"use strict";
// A single exact classifier shared by routing and provider-failure recovery.
// No short continuation, command, mixed request or inferred emotional state.
function socialProfile(text,botName=""){
 if(typeof text!=="string"||!text.trim()||text.length>120||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return null;
 const s=require("./aiLocalQueryText").localQueryText(text,botName);
 // A simple introduction is a local identity fact, not a tool operation.
 // Accept only explicit bounded forms and the configured bot name.
 const normalize=v=>String(v||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim();
 const n=normalize(botName);
 if(n.length>=2&&n.length<=40&&/^[\p{L}\p{N} _-]+$/u.test(n)){
  const direct=normalize(text).replace(/[.!?]+$/,"").trim();
  const forms=new Set(["se apresente","se apresente para mim","se apresente para a meta ai","se apresente pra meta ai"]);
  if(forms.has(s))return {kind:"introduction",target:s.includes("meta ai")?"meta":"self"};
  for(const lead of ["@meta ai conheca o "+n+". "+n+", ","meta ai, conheca o "+n+". "+n+", "]){
   if(direct.startsWith(lead)&&["se apresente para a meta ai","se apresente pra meta ai"].includes(direct.slice(lead.length)))return {kind:"introduction",target:"meta"};
  }
 }
 if(/^(?:bom dia|boa tarde|boa noite)$/.test(s))return {kind:"time_greeting",value:s};
 if(/^(?:oi|ola|opa|salve)$/.test(s))return {kind:"greeting"};
 if(/^(?:tudo bem|(?:oi|ola|opa|e ai),? (?:tudo bem|tudo certo|beleza))$/.test(s))return {kind:"check_in"};
 if(/^(?:ta vivo|esta vivo|ta ai|esta ai|vc ta ai|voce esta ai)$/.test(s))return {kind:"presence"};
 if(/^(?:valeu|obrigado|obrigada|muito obrigado|muito obrigada|vlw|tmj|tamo junto)$/.test(s))return {kind:"thanks"};
 if(/^(?:kkkk+|haha(?:ha)*)$/.test(s))return {kind:"laughter"};
 return null;
}
function isSocialTurn(text,botName=""){return Boolean(socialProfile(text,botName));}
module.exports={socialProfile,isSocialTurn};
