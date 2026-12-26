"use strict";
// Exact SDK, synthetic options, no socket or external media fetch.
// Observe actual generator/codec output before changing application guards.
const assert=require("node:assert/strict");
const sdk=require("gitplog");
const codec=sdk.proto.Message;
const base={name:"Synthetic poll",values:["Alpha","Beta"],selectableCount:1};
const future=new Date(Date.now()+3600000);
const cases=[
 ["basic",{}],["expiry",{endDate:future}],["hide_true",{hideVoter:true}],["hide_false",{hideVoter:false}],
 ["add_true",{canAddOption:true}],["add_false",{canAddOption:false}],
 ["combined",{endDate:future,hideVoter:true,canAddOption:false}],["multi",{selectableCount:0}]
];
function describe(value){
 const out=[];
 function visit(v,p,depth){
  if(depth>8||!v||typeof v!=="object"||ArrayBuffer.isView(v))return;
  for(const key of Object.keys(v).slice(0,100)){
   const x=v[key],at=p+"."+key;
   if(/end|expir|voter|privacy|addoption|option.*count|selectable/i.test(key)){
    const n=typeof x==="boolean"||typeof x==="number"||typeof x==="string"?x:typeof x?.toNumber==="function"?x.toNumber():null;
    out.push({path:at,type:typeof x,value:typeof n==="string"?n.slice(0,100):n});
   }
   visit(x,at,depth+1);
  }
 }
 visit(value,"message",0);
 return {rootKeys:Object.keys(value||{}).sort(),fields:out};
}
async function run(){
 assert.equal(typeof sdk.generateWAMessageContent,"function");
 for(const [name,extra] of cases){
  try{
   const raw=await sdk.generateWAMessageContent({poll:{...base,...extra}},{});
   const decoded=codec.decode(codec.encode(codec.fromObject(raw)).finish());
   const root=Object.keys(decoded).find(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&decoded[k]);
   assert.ok(root,"poll creation message missing");
   assert.deepEqual(decoded[root].options.map(x=>x.optionName),base.values);
   console.log("GITPLOG_POLL_FIELD_TRACE",JSON.stringify({name,raw:describe(raw),decoded:describe(decoded)}));
  }catch(e){console.log("GITPLOG_POLL_FIELD_TRACE_ERROR",JSON.stringify({name,error:e?.name||"Error",message:String(e?.message||"").slice(0,160)}));if(name==="basic")throw e;}
 }
 console.log("GITPLOG_POLL_FIELD_TRACE_COMPLETE");
}
run().catch(()=>{console.error("POLL_TRACE_FAILED");process.exitCode=1;});
