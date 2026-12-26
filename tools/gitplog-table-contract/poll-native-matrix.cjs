"use strict";
// Native Gitplog contract: no patched codec, no synthetic extension injection,
// no auth or socket. Separate from the version-specific official Baileys tests.
const assert=require("node:assert/strict");
const sdk=require("gitplog");
const {sendContent}=require("./src/utils/aiAdvancedPolls");
const {verifyGitplogPoll}=require("./src/utils/gitplogPollVerifier");
const codec=sdk.proto.Message;
const now=()=>Date.parse("2026-01-01T00:00:00.000Z");
const endDate="2026-01-02T00:00:00.000Z";
function unpack(bytes){
 const data=Buffer.from(bytes),n=data.at(-1);
 assert.ok(n>=1&&n<=16&&data.subarray(-n).every(x=>x===n),"unexpected serializer padding");
 return codec.decode(data.subarray(0,-n));
}
function inspect(message,p){
 const keys=Object.keys(message).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&message[k]);
 assert.equal(keys.length,1);
 const wire=message[keys[0]];
 assert.equal(wire.name,p.name);assert.equal(wire.selectableOptionsCount,p.selectableCount);
 assert.deepEqual(wire.options.map(o=>o.optionName),p.values);
 for(const [inKey,outKey] of [["endDate","endTime"],["hideVoter","hideParticipantName"],["canAddOption","allowAddOption"]]){
  if(Object.hasOwn(p,inKey)){
   assert.ok(Object.hasOwn(wire,outKey),outKey+" missing");
   assert.equal(inKey==="endDate"?Number(wire[outKey]):wire[outKey],inKey==="endDate"?Date.parse(p[inKey]):p[inKey]);
  }else if(inKey==="endDate"){
   assert.equal(Object.hasOwn(wire,outKey),false,"unexpected expiry");
  }else{
   // Exact native defaults observed in 51898131627: both boolean fields
   // are encoded as false when omitted, for ordinary and single-choice polls.
   assert.ok(Object.hasOwn(wire,outKey),outKey+" native default missing");
   assert.equal(wire[outKey],false,outKey+" unexpected native default");
  }
 }
}
async function main(){
 const original=Object.fromEntries(["encode","decode","fromObject","toObject"].map(k=>[k,codec.PollCreationMessage[k]]));
 const states=[undefined,false,true];let count=0;
 for(let size=2;size<=8;size++){
  const values=Array.from({length:size},(_,i)=>"Opção "+(i+1));
  for(let selectableCount=0;selectableCount<=size;selectableCount++){
   for(const hideVoter of states)for(const canAddOption of states)for(const expiry of [undefined,endDate]){
    const p={name:"Preferência",values,selectableCount,...(hideVoter===undefined?{}:{hideVoter}),...(canAddOption===undefined?{}:{canAddOption}),...(expiry?{endDate:expiry}:{})};
    const result=await verifyGitplogPoll(p,{baileys:sdk,now});
    assert.equal(result.supported,true,JSON.stringify({size,selectableCount,hideVoter,canAddOption,expiry,unsupported:result.unsupported}));
    const raw=await sdk.generateWAMessageContent(sendContent(p,{now}),{});
    const decoded=codec.decode(codec.encode(codec.fromObject(raw)).finish());
    try{
     inspect(decoded,p);
     const again=codec.decode(codec.encode(decoded).finish());
     inspect(again,p);
     // Actual SDK pre-encryption serialization, not an actual socket relay.
     inspect(unpack(sdk.encodeWAMessage(again)),p);
    }catch(error){
     console.error("GITPLOG_NATIVE_POLL_CASE_FAILED",JSON.stringify({size,selectableCount,hideVoter,canAddOption,expiry,message:error.message}));
     throw error;
    }
    count++;
   }
  }
 }
 assert.equal(count,756);
 for(const [key,fn] of Object.entries(original))assert.equal(codec.PollCreationMessage[key],fn,"codec mutated");
 console.log("GITPLOG_NATIVE_POLL_MATRIX_OK",JSON.stringify({cases:count,codecUnmodified:true,defaults:{hideVoter:false,canAddOption:false,expiry:"absent"},serialization:"offline",delivery:"not_tested"}));
}
main().catch(e=>{console.error("GITPLOG_NATIVE_POLL_MATRIX_FAILED",String(e?.message||"").slice(0,400));process.exitCode=1;});
