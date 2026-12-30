"use strict";
const {validatePlan}=require("./altare-reviewed-release.cjs");
const SHA=/^[a-f0-9]{40}$/;
function fail(code){return Object.assign(Error(code),{code});}
function validSha(value){return typeof value==="string"&&SHA.test(value);}
function createSupervisorRuntime({readPlan,readRevision,apply,restore,launch,stop,waitReady,publish=async()=>{},journal,readPrevious=async()=>null,writePrevious=async()=>{},readSubject=async()=>"",settleRecovered=async()=>{}}){
 for(const f of [readPlan,readRevision,apply,restore,launch,stop,waitReady,publish,readPrevious,writePrevious,readSubject,settleRecovered])if(typeof f!=="function")throw fail("SUPERVISOR_ADAPTER_REQUIRED");
 if(typeof journal?.add!=="function")throw fail("SUPERVISOR_JOURNAL_REQUIRED");
 let child=null,revision=null,ready=false,busy=false;
 const approvedJobs=new WeakSet();
 const revisionOf=async()=>{const v=await readRevision();if(!validSha(v))throw fail("RELEASE_INSTALLED_UNKNOWN");return v;};
 async function halt(){
  if(!child){ready=false;return;}
  const running=child;ready=false;
  // Adapter must resolve only after graceful exit AND process disappearance.
  await stop(running);
  if(child!==running)throw fail("SUPERVISOR_CHILD_CHANGED");
  child=null;
 }
 async function boot(expected){
  if(child)throw fail("SUPERVISOR_CHILD_ALREADY_RUNNING");
  if(await revisionOf()!==expected)throw fail("RELEASE_HEAD_MISMATCH");
  ready=false;revision=expected;
  journal.add("boot");
  child=await launch(expected);
  if(!child)throw fail("SUPERVISOR_CHILD_START_FAILED");
  const observed=await waitReady(child,expected);
  if(observed?.ready!==true||observed.revision!==expected)throw fail("SUPERVISOR_READY_MISMATCH");
  if(await revisionOf()!==expected)throw fail("RELEASE_HEAD_MISMATCH");
  ready=true;journal.add("ready");
 }
 async function start(){
  if(busy||child)throw fail("SUPERVISOR_BUSY");
  busy=true;
  try{await boot(await revisionOf());}
  catch(e){await halt();throw e;}
  finally{busy=false;}
 }
 async function prepare(action){
  if(busy||!ready||!child)throw fail("SUPERVISOR_BUSY");
  const current=await revisionOf();
  if(current!==revision)throw fail("RELEASE_HEAD_MISMATCH");
  let job;
  if(action==="update"){
   const plan=validatePlan(await readPlan());
   if(plan.revision===current)throw fail("RELEASE_ALREADY_CURRENT");
   if(!Object.hasOwn(plan.from,current))throw fail("RELEASE_BASE_NOT_APPROVED");
   job=Object.freeze({action,before:current,target:plan.revision,plan});
  }else if(action==="rollback"){
   const previous=await readPrevious();
   if(!previous||!validSha(previous.previous)||previous.current!==current||previous.previous===current)throw fail("NO_PREVIOUS_RELEASE");
   job=Object.freeze({action,before:current,target:previous.previous});
  }else if(action==="restart")job=Object.freeze({action,before:current,target:current});
  else throw fail("INVALID_REQUEST");
  approvedJobs.add(job);return job;
 }
 async function notify(receipt,outcome){
  if(!receipt||!ready||!child)return;
  try{await publish(child,receipt,outcome);}catch{/* Messaging failure does not invalidate healthy code. */}
 }
 async function execute(action,job,receipt){
  if(!job||!approvedJobs.has(job)||job.action!==action)throw fail("SUPERVISOR_JOB_INVALID");
  approvedJobs.delete(job);
  if(busy||!ready||!child)throw fail("SUPERVISOR_BUSY");
  busy=true;
  try{
   if(await revisionOf()!==job.before||revision!==job.before)throw fail("RELEASE_HEAD_MISMATCH");
   // Never begin a checkout when the old process has not shut down cleanly.
   await halt();
   try{
    if(action==="update")await apply(job.plan);
    if(action==="rollback")await restore(job.target,job.before);
    await boot(job.target);
    if(action!=="restart")await writePrevious({current:job.target,previous:job.before});
   }catch{
    // Stop candidate before restoring the previously running revision.
    await halt();
    const actual=await revisionOf();
    if(actual!==job.before){
     if(actual!==job.target)throw fail("SUPERVISOR_RECOVERY_UNKNOWN_HEAD");
     await restore(job.before,actual);
    }
    await boot(job.before);
    await settleRecovered(job.before);
    if(action!=="restart")journal.add(action+"_failed");
    await notify(receipt,{ready:true,applied:false,revision:job.before});
    return {status:"recovered",revision:job.before};
   }
   if(action!=="restart")journal.add(action+"_applied");
   let subject="";try{subject=String(await readSubject(job.target)).slice(0,240);}catch{}
   await notify(receipt,{ready:true,applied:action==="update",revision:job.target,subject});
   return {status:action==="restart"?"restarted":"applied",revision:job.target};
  }finally{busy=false;}
 }
 async function close(){if(busy)throw fail("SUPERVISOR_BUSY");busy=true;try{await halt();}finally{busy=false;}}
 return {start,prepare,execute,close,status:()=>({revision,ready,busy,running:Boolean(child)})};
}
module.exports={createSupervisorRuntime};
