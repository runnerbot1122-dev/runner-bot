"use strict";
// Read-only provider-specific capability report. The caller binds SDK identity.
const {verifyGitplogPoll}=require("./gitplogPollVerifier");
async function probeGitplogCapabilities({baileys,now=Date.now,verify=verifyGitplogPoll,probe=options=>require("./aiMessageCapabilities").probeCapabilities(options),current=()=>true}={}){
 if(!baileys||!current())throw Error("gitplog_capabilities_unavailable");
 const r={...await probe({baileys,now})};
 const base={name:"Capability probe",values:["Alpha","Beta"],selectableCount:1};
 const expiry=new Date(now()+3600000).toISOString();
 const checks=new Map();
 for(const [name,extra] of [["basic",{}],["multi",{selectableCount:2}],["expiry",{endDate:expiry}],["privacy_true",{hideVoter:true}],["privacy_false",{hideVoter:false}],["add_true",{canAddOption:true}],["add_false",{canAddOption:false}],["all",{endDate:expiry,hideVoter:true,canAddOption:false}]]){
  if(!current())throw Error("gitplog_capabilities_unavailable");
  let result;
  try{result=await verify({...base,...extra},{baileys,now});}catch{}
  if(!current())throw Error("gitplog_capabilities_unavailable");
  checks.set(name,result?.supported===true);
 }
 const status=ok=>ok?"encoded":"not_verified";
 return Object.freeze({...r,basicPoll:status(checks.get("basic")),multiPoll:status(checks.get("multi")),pollExpiry:status(checks.get("expiry")),pollVoterPrivacy:status(checks.get("privacy_true")&&checks.get("privacy_false")),pollAddOption:status(checks.get("add_true")&&checks.get("add_false")),pollCombined:status(checks.get("all")),miniApp:"blocked_external_trust",richHtml:"not_approved",delivery:"not_tested"});
}
module.exports={probeGitplogCapabilities};
