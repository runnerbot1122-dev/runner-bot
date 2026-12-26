"use strict";
const sdk=require("gitplog");
const {probeGitplogCapabilities}=require("../src/utils/gitplogCapabilities");
async function main(){
 const r=await probeGitplogCapabilities({baileys:sdk,now:()=>Date.parse("2026-01-01T00:00:00Z")});
 console.log("GITPLOG_PUBLIC_CAPABILITIES",JSON.stringify(r));
}
main().catch(()=>{console.error("CAPABILITY_PROBE_FAILED");process.exitCode=1;});
