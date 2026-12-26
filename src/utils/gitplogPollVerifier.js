"use strict";
// Gitplog 1.1.1 wire contract observed in isolated CI 51885665645 and 51886205192.
// Caller must bind the exact SDK factory; never use this as a generic SDK verifier.
const {validateAdvancedPoll,sendContent}=require("./aiAdvancedPolls");
async function verifyGitplogPoll(input,{baileys,now=Date.now}={}){
 const p=validateAdvancedPoll(input,{now});
 const codec=baileys?.proto?.Message;
 if(typeof baileys?.generateWAMessageContent!=="function"||!["fromObject","encode","decode"].every(k=>typeof codec?.[k]==="function"))throw Error("poll_codec_unavailable");
 const raw=await baileys.generateWAMessageContent(sendContent(p,{now}),{});
 const decoded=codec.decode(codec.encode(codec.fromObject(raw)).finish());
 const entries=Object.keys(decoded||{}).filter(k=>/^pollCreationMessage(?:V[0-9]+)?$/.test(k)&&decoded[k]);
 if(entries.length!==1)throw Error("poll_codec_unavailable");
 const wire=decoded[entries[0]],unsupported=[];
 if(wire.name!==p.name||!Array.isArray(wire.options)||JSON.stringify(wire.options.map(o=>o.optionName))!==JSON.stringify(p.values)||wire.selectableOptionsCount!==p.selectableCount)unsupported.push("seleção ou opções");
 if(Object.hasOwn(p,"endDate")?(!Object.hasOwn(wire,"endTime")||Number(wire.endTime)!==Date.parse(p.endDate)):Object.hasOwn(wire,"endTime"))unsupported.push("expiração");
 if(Object.hasOwn(p,"canAddOption")?(!Object.hasOwn(wire,"allowAddOption")||wire.allowAddOption!==p.canAddOption):(Object.hasOwn(wire,"allowAddOption")&&wire.allowAddOption!==false))unsupported.push("adição de opções");
 // Observed Gitplog defaults are false for omitted booleans. Preserve every
 // explicit value; omitted flags must not unexpectedly activate a setting.
 if(Object.hasOwn(p,"hideVoter")?(!Object.hasOwn(wire,"hideParticipantName")||wire.hideParticipantName!==p.hideVoter):(Object.hasOwn(wire,"hideParticipantName")&&wire.hideParticipantName!==false))unsupported.push("privacidade dos votos");
 return {supported:unsupported.length===0,unsupported};
}
module.exports={verifyGitplogPoll};
