"use strict";
const {allowed}=require("./aiDeveloperInspector");
const REPO="runnerbot1122-dev/runner-bot",BASE="feat/ai-terminal-v2";
const SHA=/^[a-f0-9]{40}$/,ID=/^[a-f0-9]{32}$/;
function createBranchManager({request=fetch,token=()=>process.env.BOT_GITHUB_WRITE_TOKEN}={}){
    let active=false;
    return async function createBranch(ctx,plan){
        if(!allowed(ctx)||ctx.sender!==ctx.chat||typeof ctx.sessionId!=="string"||!ctx.sessionId)throw Error("forbidden");
        if(!plan||typeof plan.id!=="string"||!ID.test(plan.id)||plan.repository!==REPO||plan.base!==BASE||plan.branch!=="ai-draft/"+plan.id||typeof plan.baseSha!=="string"||!SHA.test(plan.baseSha))throw Error("invalid_plan");
        if(active)throw Error("busy");
        const credential=String(token()||"").trim();
        if(!credential)throw Error("github_write_not_configured");
        active=true;
        try{
            const ref="refs/heads/"+plan.branch;
            // Only create a new reference. Never update, force-push or delete refs.
            const response=await request("https://api.github.com/repos/"+REPO+"/git/refs",{
                method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
                headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+credential,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"bot-developer-agent"},
                body:JSON.stringify({ref,sha:plan.baseSha})
            });
            if(response.status!==201||!response.body){
                if(response.body)await response.body.cancel().catch(()=>{});
                return {status:"unconfirmed"};
            }
            const reader=response.body.getReader(),chunks=[];let bytes=0;
            try{
                while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536)throw Error("response_limit");chunks.push(Buffer.from(value));}
            }finally{await reader.cancel().catch(()=>{});}
            const result=JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if(result?.ref!==ref||result.object?.type!=="commit"||result.object?.sha!==plan.baseSha)return {status:"unconfirmed"};
            return {status:"created",branch:plan.branch,baseSha:plan.baseSha};
        }catch{return {status:"unconfirmed"};}
        finally{active=false;}
    };
}
const createBranch=createBranchManager();
module.exports={createBranchManager,createBranch};
