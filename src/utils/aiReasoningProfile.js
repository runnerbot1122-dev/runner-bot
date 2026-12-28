"use strict";
// Conservative local classification: only complete, unambiguous social turns
// can skip the tool planner. A short request is not necessarily trivial.
function isSocialTurn(text,botName=""){
 if(typeof text!=="string"||!text.trim()||text.length>120||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return false;
 const norm=s=>s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim();
 let s=norm(text);
 const name=typeof botName==="string"?norm(botName):"";
 if(name&&s.startsWith(name)&&/^[ ,!:]/.test(s.slice(name.length)))s=s.slice(name.length).replace(/^[ ,!:]+/,"");
 s=s.replace(/[.!?]+$/,"").trim();
 // No "ok", "continue", "sim" or bare "ping": these can refer to a task.
 return /^(?:oi|ola|opa|bom dia|boa tarde|boa noite|tudo bem|oi,? tudo bem|ola,? tudo bem|valeu|obrigado|obrigada|muito obrigado|muito obrigada|vlw|tmj|tamo junto|kkkk+|haha(?:ha)*)$/.test(s);
}
module.exports={isSocialTurn};
