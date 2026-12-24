"use strict";
const {allowed}=require("./aiDeveloperInspector");
const REPO="runnerbot1122-dev/runner-bot",BASE="feat/ai-terminal-v2",WORKFLOW="ai-draft-validation.yml";
const SHA=/^[a-f0-9]{40}$/,BRANCH=/^ai-draft\/[a-f0-9]{32}$/;
function clean(s){return typeof s==="string"?s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g," ").slice(0,100):"";}
function createCIMonitor({request=fetch,token=()=>process.env.BOT_GITHUB_READ_TOKEN}={}){
    let active=false;
    return async function monitor(ctx,{number,commitSha,baseSha}={}){
        if(!allowed(ctx)||ctx.sender!==ctx.chat)throw Error("forbidden");
        if(!Number.isSafeInteger(number)||number<1||typeof commitSha!=="string"||!SHA.test(commitSha)||(baseSha!==undefined&&(typeof baseSha!=="string"||!SHA.test(baseSha))))throw Error("invalid_ci_target");
        if(active)throw Error("busy");
        const credential=String(token()||"").trim();
        if(!credential)throw Error("github_not_configured");
        active=true;
        async function get(suffix){
            const r=await request("https://api.github.com/repos/"+REPO+suffix,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+credential,"X-GitHub-Api-Version":"2022-11-28","User-Agent":"bot-developer-agent"}});
            if(!r.ok||!r.body)throw Error("github_unavailable");
            const reader=r.body.getReader(),chunks=[];let bytes=0;
            try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1048576)throw Error("response_limit");chunks.push(Buffer.from(value));}}
            finally{await reader.cancel().catch(()=>{});}
            return JSON.parse(Buffer.concat(chunks).toString("utf8"));
        }
        const report={number,commitSha,coverage:"syntax_only",releaseApproved:false};
        try{
            const pr=await get("/pulls/"+number);
            if(pr?.number!==number||pr.state!=="open"||pr.draft!==true||pr.head?.repo?.full_name!==REPO||pr.base?.repo?.full_name!==REPO||pr.base?.ref!==BASE||typeof pr.head?.ref!=="string"||!BRANCH.test(pr.head.ref)||typeof pr.base?.sha!=="string"||!SHA.test(pr.base.sha)||pr.head.sha!==commitSha||(baseSha!==undefined&&pr.base.sha!==baseSha))return {...report,status:"stale"};
            const runs=await get("/actions/workflows/"+WORKFLOW+"/runs?event=push&head_sha="+commitSha+"&per_page=30");
            if(!Array.isArray(runs?.workflow_runs)||!Number.isSafeInteger(runs.total_count)||runs.total_count!==runs.workflow_runs.length||runs.total_count>30)throw Error("ci_incomplete");
            const matches=runs.workflow_runs.filter(r=>r?.head_sha===commitSha&&r.head_branch===pr.head.ref&&r.event==="push");
            if(!matches.length)return {...report,status:"not_found"};
            if(matches.some(r=>!Number.isSafeInteger(r.id)||r.id<1||!Number.isSafeInteger(r.run_attempt)||r.run_attempt<1))throw Error("ci_incomplete");
            matches.sort((a,b)=>b.id-a.id||b.run_attempt-a.run_attempt);
            const run=matches[0],link="https://github.com/"+REPO+"/actions/runs/"+run.id;
            let status=run.status==="completed"?run.conclusion==="success"?"passed":run.conclusion==="failure"?"failed":"inconclusive":"pending";
            let failedJobs=[];
            if(status==="failed"){
                try{
                    const jobs=await get("/actions/runs/"+run.id+"/attempts/"+run.run_attempt+"/jobs?per_page=30");
                    if(Array.isArray(jobs?.jobs)&&jobs.total_count===jobs.jobs.length)failedJobs=jobs.jobs.filter(j=>j.conclusion==="failure").slice(0,5).map(j=>clean(j.name)).filter(Boolean);
                }catch{/* Failure status remains valid even if job detail is unavailable. */}
            }
            const fresh=await get("/pulls/"+number);
            if(fresh?.number!==number||fresh.state!=="open"||fresh.draft!==true||fresh.head?.sha!==commitSha||fresh.head?.ref!==pr.head.ref||fresh.head?.repo?.full_name!==REPO||fresh.base?.repo?.full_name!==REPO||fresh.base?.ref!==BASE||fresh.base?.sha!==pr.base.sha)return {...report,status:"stale"};
            return {...report,status,runId:run.id,attempt:run.run_attempt,url:link,failedJobs};
        }finally{active=false;}
    };
}
const monitorCI=createCIMonitor();
function formatCI(r){
    const labels={stale:"PR alterado ou fora do escopo revisado",not_found:"Nenhum workflow encontrado para este commit",pending:"Aguardando ou em execução",passed:"Validação de sintaxe aprovada",failed:"Validação de sintaxe falhou",inconclusive:"Resultado inconclusivo"};
    return ["CI do PR #"+r.number,"Commit: "+r.commitSha,labels[r.status]||"Resultado desconhecido",...(r.url?[r.url]:[]),...(r.failedJobs?.length?["Jobs com falha: "+r.failedJobs.join(", ")]:[]),"Cobertura: validação estática; não atesta comportamento funcional, segurança ou liberação."].join("\n");
}
module.exports={createCIMonitor,monitorCI,formatCI};
