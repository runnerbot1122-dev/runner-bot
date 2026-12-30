"use strict";
const {spawn}=require("node:child_process");
const {setTimeout:sleep}=require("node:timers/promises");
const {randomUUID}=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const VERSION="altare-manager-v1";
const SHA=/^[a-f0-9]{40}$/;
function fail(code){return Object.assign(Error(code),{code});}
function createProcessAdapter({root,env,attach,ensureStopped,spawnChild=spawn,request=fetch,readyTimeout=90000,stopTimeout=50000,clock=Date.now,wait=sleep,log=()=>{}}){
 if(!path.isAbsolute(root)||typeof attach!=="function"||typeof ensureStopped!=="function")throw fail("SUPERVISOR_ADAPTER_REQUIRED");
 const states=new WeakMap();
 let active=null;
 function stateFor(child){const s=states.get(child);if(!s)throw fail("SUPERVISOR_CHILD_UNKNOWN");return s;}
 function launch(revision){
  if(!SHA.test(revision)||active)throw fail("SUPERVISOR_LAUNCH_REFUSED");
  ensureStopped();
  const child=spawnChild(process.execPath,["index.js"],{cwd:root,env:{...env,BOT_BUILD_COMMIT:revision,RUNNER_SUPERVISOR:"true"},stdio:["ignore","inherit","inherit","ipc"]});
  const state={revision,exited:false,code:null,ready:false,control:null};
  states.set(child,state);active=child;
  child.once("error",()=>{state.exited=true;state.code=-1;if(active===child)active=null;state.control?.close();});
  child.once("exit",(code)=>{state.exited=true;state.code=code;if(active===child)active=null;state.control?.close();});
  const onMessage=m=>{
   if(m?.protocol===VERSION&&m.kind==="ready"&&m.revision===revision&&Object.keys(m).length===3)state.ready=true;
  };
  child.on("message",onMessage);
  try{state.control=attach(child);}catch{child.kill("SIGTERM");throw fail("SUPERVISOR_ATTACH_FAILED");}
  return child;
 }
 async function stop(child){
  const s=stateFor(child);
  if(!s.exited){
   if(active!==child)throw fail("SUPERVISOR_CHILD_CHANGED");
   child.kill("SIGTERM");
   const end=clock()+stopTimeout;
   while(!s.exited&&clock()<end)await wait(100);
   if(!s.exited)throw fail("SUPERVISOR_STOP_TIMEOUT");
   if(s.code!==0)throw fail("SUPERVISOR_SHUTDOWN_INCOMPLETE");
  }
  ensureStopped();
 }
 async function waitReady(child,revision){
  const s=stateFor(child),end=clock()+readyTimeout;
  if(s.revision!==revision)throw fail("SUPERVISOR_READY_MISMATCH");
  while(clock()<end){
   if(s.exited||active!==child)throw fail("SUPERVISOR_CHILD_EXITED");
   if(s.ready){
    try{
     const r=await request("http://127.0.0.1:27906/api/ready",{redirect:"error",signal:AbortSignal.timeout(2000)});
     if(r.ok&&await r.text()==='{"status":"ok","mode":"live"}'&&!s.exited&&active===child)return {ready:true,revision};
    }catch{}
   }
   await wait(500);
  }
  throw fail("SUPERVISOR_READY_TIMEOUT");
 }
 async function publish(child,receipt,outcome){
  const s=stateFor(child);
  if(!s.ready||s.exited||active!==child||outcome?.revision!==s.revision||outcome.ready!==true||typeof outcome.applied!=="boolean")throw fail("SUPERVISOR_NOT_READY");
  const id=randomUUID();
  await new Promise((resolve,reject)=>{
   let timer;
   const cleanup=()=>{clearTimeout(timer);child.removeListener("message",onMessage);child.removeListener("exit",onExit);};
   const onExit=()=>{cleanup();reject(fail("SUPERVISOR_CHILD_EXITED"));};
   const onMessage=m=>{if(m?.protocol!==VERSION||m.kind!=="delivery_ack"||m.id!==id)return;cleanup();m.ok===true?resolve():reject(fail("SUPERVISOR_DELIVERY_FAILED"));};
   child.on("message",onMessage);child.once("exit",onExit);
   timer=setTimeout(()=>{cleanup();reject(fail("SUPERVISOR_DELIVERY_TIMEOUT"));},15000);
   try{child.send({protocol:VERSION,kind:"delivery",id,receipt,outcome},e=>{if(e){cleanup();reject(fail("SUPERVISOR_DELIVERY_FAILED"));}});}catch{cleanup();reject(fail("SUPERVISOR_DELIVERY_FAILED"));}
  });
  log("UPDATE_NOTIFICATION_SUBMITTED");
 }
 return {launch,stop,waitReady,publish};
}
function createRevisionStore(root){
 const file=path.join(root,".altare-manager-previous.json");
 function valid(v){return v&&Object.keys(v).sort().join(",")==="current,previous"&&typeof v.current==="string"&&typeof v.previous==="string"&&SHA.test(v.current)&&SHA.test(v.previous)&&v.current!==v.previous;}
 async function readPrevious(){
  let fd;
  try{fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);}
  catch(e){if(e.code==="ENOENT")return null;throw fail("REVISION_STORE_INVALID");}
  try{
   const st=fs.fstatSync(fd);
   if(!st.isFile()||st.size>1024||(st.mode&0o077)!==0)throw fail("REVISION_STORE_INVALID");
   const v=JSON.parse(fs.readFileSync(fd,"utf8"));
   if(!valid(v))throw fail("REVISION_STORE_INVALID");
   return v;
  }catch{throw fail("REVISION_STORE_INVALID");}finally{fs.closeSync(fd);}
 }
 async function writePrevious(v){
  if(!valid(v))throw fail("REVISION_STORE_INVALID");
  const temp=file+"."+randomUUID()+".tmp";
  let fd;
  try{fd=fs.openSync(temp,"wx",0o600);fs.writeFileSync(fd,JSON.stringify(v)+"\n");fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(temp,file);}
  finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(temp);}catch(e){if(e.code!=="ENOENT")throw e;}}
 }
 return {readPrevious,writePrevious};
}
module.exports={createProcessAdapter,createRevisionStore};
