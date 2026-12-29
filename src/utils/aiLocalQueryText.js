"use strict";
// Normalize only the query for exact local read intents. Never rewrite the
// trusted inbound message or strip arbitrary names/instructions.
function localQueryText(text,botName=""){
 if(typeof text!=="string"||text.length>200||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return "";
 const norm=s=>s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim();
 let s=norm(text);
 const name=typeof botName==="string"?norm(botName):"";
 if(name.length>=2&&name.length<=40){
  const addressed=s.replace(/^(?:ei|oi|opa|fala)[ ,!:]+/,"");
  if(addressed.startsWith(name)&&/^[ ,!:]/.test(addressed.slice(name.length)))s=addressed.slice(name.length).replace(/^[ ,!:]+/,"");
 }
 return s.replace(/[?!.]+$/,"").trim();
}
module.exports={localQueryText};
