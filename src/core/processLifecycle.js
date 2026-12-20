"use strict";
function createLifecycle(){
 let stopping=false;
 const pending=new Set();
 function track(fn){
   return function(...args){
     if(stopping)return Promise.resolve();
     const task=Promise.resolve().then(()=>fn.apply(this,args));
     pending.add(task);
     task.then(()=>pending.delete(task),()=>pending.delete(task));
     return task;
   };
 }
 async function drain(){
   stopping=true;
   await Promise.allSettled([...pending]);
 }
 return {track,drain,stop(){stopping=true;},get stopping(){return stopping;}};
}
const lifecycle=createLifecycle();
function createShutdown({lifecycle,closeSettings,stopIngress=()=>{},exit=code=>process.exit(code),log=console.log,timeoutMs=45000,setTimeoutFn=setTimeout,clearTimeoutFn=clearTimeout}){
 let task;
 return function shutdown(){
   if(task)return task;
   lifecycle.stop();
   task=Promise.resolve().then(async()=>{
     const timer=setTimeoutFn(()=>{log("[SHUTDOWN] Prazo esgotado; encerramento incompleto.");exit(1);},timeoutMs);
     try{
       await lifecycle.drain();
       await stopIngress();
       await closeSettings();
       log("[SHUTDOWN] Configurações salvas; lease liberado.");
       exit(0);
     }catch{
       log("[SHUTDOWN] Falha ao finalizar configurações.");
       exit(1);
     }finally{clearTimeoutFn(timer);}
   });
   return task;
 };
}
function bootErrorCode(error){
 const allowed=/^(?:SETTINGS|VAULT|AUTH)_[A-Z0-9_]{1,64}$/;
 const code=typeof error?.code==="string"&&allowed.test(error.code)?error.code:null;
 const message=typeof error?.message==="string"&&allowed.test(error.message)?error.message:null;
 return code||message||"BOOT_FAILED";
}
module.exports={createLifecycle,lifecycle,createShutdown,bootErrorCode};
