"use strict";
const {allowed}=require("./aiDeveloperInspector");
const BASE="https://api.github.com/repos/runnerbot1122-dev/runner-bot";
const SHA=/^[a-f0-9]{40}$/;
function fail(code){return Object.assign(Error(code),{code});}
function createChecker({request=fetch,token=()=>process.env.BOT_GITHUB_READ_TOKEN,current=()=>process.env.RAILWAY_GIT_COMMIT_SHA||process.env.RENDER_GIT_COMMIT||process.env.BOT_BUILD_COMMIT}={}){
    let active=false;
    return async function check(ctx){
        if(!allowed(ctx))throw fail("forbidden");
        if(active)throw fail("busy");
        const credential=String(token()||"").trim();
        if(!credential)throw fail("not_configured");
        const installed=String(current()||"").toLowerCase();
        if(!SHA.test(installed))throw fail("unknown_installed_version");
        active=true;
        try{
            const signal=AbortSignal.timeout(15000);
            async function get(suffix){
                const r=await request(BASE+suffix,{method:"GET",redirect:"error",signal,headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+credential,"X-GitHub-Api-Version":"2022-11-28","User-Agent":"bot-update-checker"}});
                if(!r.ok||!r.body)throw fail("github_unavailable");
                const reader=r.body.getReader();let size=0;const chunks=[];
                try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512*1024)throw fail("response_too_large");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
                return JSON.parse(Buffer.concat(chunks).toString("utf8"));
            }
            const head=await get("/commits/main");
            const candidate=head.sha;
            if(typeof candidate!=="string"||!SHA.test(candidate))throw fail("invalid_response");
            if(candidate===installed)return {installed,candidate,status:"current",ci:"not_checked"};
            const comparison=await get("/compare/"+installed+"..."+candidate+"?per_page=1");
            if(comparison.status!=="ahead"||comparison.merge_base_commit?.sha!==installed)return {installed,candidate,status:"diverged",ci:"not_checked"};
            const runs=await get("/actions/runs?branch=main&head_sha="+candidate+"&per_page=100");
            if(!Array.isArray(runs.workflow_runs)||!Number.isSafeInteger(runs.total_count)||runs.total_count!==runs.workflow_runs.length)return {installed,candidate,status:"review_required",ci:"incomplete"};
            const exact=runs.workflow_runs.filter(r=>r.head_sha===candidate&&r.head_branch==="main"&&r.event==="push");
            // Latest attempt per workflow, never accept an older success over a newer failure.
            const latest=new Map();
            for(const r of exact){
                if(!Number.isSafeInteger(r.workflow_id)||!Number.isSafeInteger(r.id)||!Number.isSafeInteger(r.run_attempt))continue;
                const old=latest.get(r.workflow_id);
                if(!old||r.id>old.id||(r.id===old.id&&r.run_attempt>old.run_attempt))latest.set(r.workflow_id,r);
            }
            const selected=[...latest.values()];
            const ci=selected.length&&selected.every(r=>r.status==="completed"&&r.conclusion==="success")?"observed_success":"not_approved";
            return {installed,candidate,status:"review_required",ci};
        }finally{active=false;}
    };
}
const check=createChecker();
function formatReport(r){
    const status={current:"Versão coincide com main.",diverged:"Histórico divergente ou candidato anterior; revisão necessária.",review_required:"Candidato identificado; revisão necessária."};
    const ci={not_checked:"Não consultado",incomplete:"Resposta incompleta",observed_success:"Execuções push observadas concluídas com sucesso (não comprova todos os checks obrigatórios)",not_approved:"Sem aprovação observada suficiente"};
    return ["Atualização — consulta somente leitura","Instalado: "+r.installed,"Candidato main: "+r.candidate,status[r.status],"CI: "+ci[r.ci],"Nenhuma atualização, reinicialização ou rollback executado."].join("\n");
}
module.exports={createChecker,check,formatReport};
