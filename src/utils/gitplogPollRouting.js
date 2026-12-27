"use strict";
// Explicit provider dispatch. A missing candidate binding never selects
// the historical Baileys codec/canary, even for an ordinary poll.
// Connection approval is separate and remains blocked for Gitplog.
const {verifyAdvancedPoll,sendContent}=require("./aiAdvancedPolls");
function providerFor(ctx,{registry,env=process.env}={}){
 if(registry.has(ctx?.sock))return "gitplog";
 if(env.RUNNER_SDK==="gitplog"||ctx?.sessionId==="gitplog-candidate")return "unbound";
 if(env.RUNNER_SDK&&env.RUNNER_SDK!=="baileys")return "unbound";
 return "baileys";
}
function createPollRouter({getRegistry=()=>require("./gitplogPublicPoll").registry,getCanary=socket=>require("./aiPollCanary").getCanary(socket),verifyOfficial=verifyAdvancedPoll,env=process.env}={}){
 const extended=p=>["endDate","hideVoter","canAddOption"].some(k=>Object.hasOwn(p,k));
 return Object.freeze({
  async verify(p,{ctx,now=Date.now}={}){
   const registry=getRegistry(),provider=providerFor(ctx,{registry,env});
   if(provider==="unbound")return {supported:false};
   if(provider==="gitplog")return registry.verifyFor(ctx,p,{now});
   if(!extended(p))return verifyOfficial(p,{now});
   const canary=getCanary(ctx?.sock);
   return canary?canary.verifyConsolePoll(ctx,p):{supported:false};
  },
  async prepare(ctx,p,{now=Date.now}={}){
   const registry=getRegistry(),provider=providerFor(ctx,{registry,env});
   if(provider==="unbound")throw Error("gitplog_poll_unavailable");
   if(provider==="gitplog")return registry.prepare(ctx,p,{now});
   if(!extended(p)){
    const content=sendContent(p,{now}),socket=ctx.sock,chat=ctx.chat;
    return ()=>{
     if(providerFor(ctx,{registry:getRegistry(),env})!=="baileys"||ctx.sock!==socket||ctx.chat!==chat)throw Error("poll_provider_changed");
     return socket.sendMessage(chat,content);
    };
   }
   const canary=getCanary(ctx.sock);
   if(!canary)throw Error("advanced_poll_unavailable");
   const submit=await canary.prepareConsoleDelivery(ctx,p);
   return ()=>{
    if(providerFor(ctx,{registry:getRegistry(),env})!=="baileys")throw Error("poll_provider_changed");
    return submit();
   };
  }
 });
}
const router=createPollRouter();
module.exports={providerFor,createPollRouter,router};
