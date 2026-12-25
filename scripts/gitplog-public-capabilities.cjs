"use strict";
const sdk=require("gitplog");
const {probeCapabilities}=require("../src/utils/aiMessageCapabilities");
const {verifyAdvancedPoll}=require("../src/utils/aiAdvancedPolls");
async function main(){
 const now=()=>Date.parse("2026-01-01T00:00:00Z");
 const r=await probeCapabilities({baileys:sdk,now});
 console.log("GITPLOG_PUBLIC_CAPABILITIES",JSON.stringify(r));
 const base={name:"Offline fixture",values:["Alpha","Beta"],selectableCount:1};
 const expiry="2026-01-01T01:00:00.000Z";
 const trials=[["basic",{}],["expiry",{endDate:expiry}],["privacy_true",{hideVoter:true}],["privacy_false",{hideVoter:false}],["add_true",{canAddOption:true}],["add_false",{canAddOption:false}],["all",{endDate:expiry,hideVoter:true,canAddOption:true}]];
 for(const [name,extra] of trials){
  let result={supported:false};
  try{result=await verifyAdvancedPoll({...base,...extra},{baileys:sdk,now});}catch{}
  console.log("GITPLOG_POLL_CONTRACT",name,result.supported===true?"encoded":"not_verified");
 }
}
main().catch(()=>{console.error("CAPABILITY_PROBE_FAILED");process.exitCode=1;});
