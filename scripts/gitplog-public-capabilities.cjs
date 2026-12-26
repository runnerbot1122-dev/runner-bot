"use strict";
const sdk=require("gitplog");
const {probeCapabilities}=require("../src/utils/aiMessageCapabilities");
const {verifyGitplogPoll}=require("../src/utils/gitplogPollVerifier");
async function main(){
 const now=()=>Date.parse("2026-01-01T00:00:00Z");
 const r={...await probeCapabilities({baileys:sdk,now})};
 const checks=new Map();
 const base={name:"Offline fixture",values:["Alpha","Beta"],selectableCount:1};
 const expiry="2026-01-01T01:00:00.000Z";
 const trials=[["basic",{}],["expiry",{endDate:expiry}],["privacy_true",{hideVoter:true}],["privacy_false",{hideVoter:false}],["add_true",{canAddOption:true}],["add_false",{canAddOption:false}],["all",{endDate:expiry,hideVoter:true,canAddOption:true}]];
 for(const [name,extra] of trials){
  let result={supported:false};
  try{result=await verifyGitplogPoll({...base,...extra},{baileys:sdk,now});}catch{}
  checks.set(name,result.supported===true);
  console.log("GITPLOG_POLL_CONTRACT",name,result.supported===true?"encoded":"not_verified");
 }
 r.pollExpiry=checks.get("expiry")?"encoded":"not_verified";
 r.pollVoterPrivacy=checks.get("privacy_true")&&checks.get("privacy_false")?"encoded":"not_verified";
 r.pollAddOption=checks.get("add_true")&&checks.get("add_false")?"encoded":"not_verified";
 console.log("GITPLOG_PUBLIC_CAPABILITIES",JSON.stringify(r));
}
main().catch(()=>{console.error("CAPABILITY_PROBE_FAILED");process.exitCode=1;});
