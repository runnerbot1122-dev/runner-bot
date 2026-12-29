"use strict";
// A single exact classifier shared by routing and provider-failure recovery.
// No short continuation, command, mixed request or inferred emotional state.
function socialProfile(text,botName=""){
 if(typeof text!=="string"||!text.trim()||text.length>120||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return null;
 const s=require("./aiLocalQueryText").localQueryText(text,botName);
 if(/^(?:bom dia|boa tarde|boa noite)$/.test(s))return {kind:"time_greeting",value:s};
 if(/^(?:oi|ola|opa|e ai|fala ai|salve)$/.test(s))return {kind:"greeting"};
 if(/^(?:(?:oi|ola|opa|e ai),? )?(?:tudo bem|tudo certo|beleza)$/.test(s)&&s!=="beleza")return {kind:"check_in"};
 if(/^(?:ta vivo|esta vivo|ta ai|esta ai|vc ta ai|voce esta ai)$/.test(s))return {kind:"presence"};
 if(/^(?:valeu|obrigado|obrigada|muito obrigado|muito obrigada|vlw|tmj|tamo junto)$/.test(s))return {kind:"thanks"};
 if(/^(?:kkkk+|haha(?:ha)*)$/.test(s))return {kind:"laughter"};
 return null;
}
function isSocialTurn(text,botName=""){return Boolean(socialProfile(text,botName));}
module.exports={socialProfile,isSocialTurn};
