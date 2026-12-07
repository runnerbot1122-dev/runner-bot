"use strict";
const crypto=require("node:crypto");
const {allowed}=require("./aiDeveloperInspector");
const {checkSource}=require("./aiExecutionEngine");
const {astReview}=require("./aiBugDetection");
const {analyzeDraft}=require("./aiArchitectureReview");
const {testCommand,validateCases}=require("./aiCommandTest");
const REPO="runnerbot1122-dev/runner-bot",BASE="feat/ai-terminal-v2";
const PATH=/^src\/commands\/(?:member|menu)\/[a-z][a-z0-9_-]{0,39}\.js$/;
const SHA=/^[a-f0-9]{40}$/,HASH=/^[a-f0-9]{64}$/;
const TTL=120000;
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
function scope(ctx){
    if(!allowed(ctx)||ctx.sender!==ctx.chat||typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128||typeof ctx.message.key.id!=="string"||!ctx.message.key.id)throw Error("forbidden");
    return JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);
}
function createBaseLookup({request=fetch,token=()=>process.env.BOT_GITHUB_READ_TOKEN}={}){
    let active=false;
    return async function lookup(ctx,name){
        scope(ctx);
        if(typeof name!=="string"||!PATH.test(name))throw Error("invalid_path");
        if(active)throw Error("busy");
        const credential=String(token()||"").trim();
        if(!credential)throw Error("github_not_configured");
        active=true;
        async function get(suffix){
            const response=await request("https://api.github.com/repos/"+REPO+suffix,{
                method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),
                headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+credential,"X-GitHub-Api-Version":"2022-11-28","User-Agent":"bot-developer-agent"}
            });
            if(!response.ok||!response.body)throw Error("github_unavailable");
            const reader=response.body.getReader(),chunks=[];let bytes=0;
            try{
                while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1024*1024)throw Error("github_response_limit");chunks.push(Buffer.from(value));}
            }finally{await reader.cancel().catch(()=>{});}
            return JSON.parse(Buffer.concat(chunks).toString("utf8"));
        }
        try{
            const ref=await get("/git/ref/heads/"+BASE.split("/").map(encodeURIComponent).join("/"));
            const sha=ref?.object?.sha;
            if(ref?.ref!=="refs/heads/"+BASE||ref.object?.type!=="commit"||typeof sha!=="string"||!SHA.test(sha))throw Error("invalid_base");
            const dir=name.slice(0,name.lastIndexOf("/"));
            const entries=await get("/contents/"+dir+"?ref="+sha);
            // GitHub's contents directory listing is capped at 1000. Never infer absence from a capped list.
            if(!Array.isArray(entries)||entries.length>=1000||entries.some(e=>!e||typeof e.name!=="string"||!e.name||e.name.includes("/")||e.path!==dir+"/"+e.name))throw Error("directory_unconfirmed");
            if(entries.some(e=>e.path.toLowerCase()===name.toLowerCase()))throw Error("remote_path_exists");
            return Object.freeze({repository:REPO,base:BASE,baseSha:sha,path:name,absent:true});
        }finally{active=false;}
    };
}
const lookupBase=createBaseLookup();
function createPublicationPlanner(ctx,{manager,lookup=lookupBase,check=checkSource,now=Date.now,createBranch,writeCommit,openPullRequest,runDraft}={}){
    const owner=scope(ctx);
    if(!manager||typeof manager.read!=="function"||typeof lookup!=="function"||typeof check!=="function")throw Error("invalid_workspace");
    let pending=null,active=false,origin=null,lastBranch=null,branchOrigin=null,commitExpiresAt=0,prOrigin=null,prExpiresAt=0;
    function auth(c){if(scope(c)!==owner)throw Error("forbidden");if(pending&&pending.expiresAt<=now())pending=null;}
    async function read(name){
        const draft=await manager.read(name);
        if(draft.name!==name||draft.originalHash!==null||typeof draft.source!=="string"||!draft.source.trim()||Buffer.byteLength(draft.source)>8192||!HASH.test(draft.currentHash)||hash(draft.source)!==draft.currentHash)throw Error("invalid_draft");
        if(/(?:api[_-]?key|secret|password|authorization|private[_-]?key|process\s*\.\s*env|BEGIN [A-Z ]*PRIVATE KEY|bearer\s)/i.test(draft.source))throw Error("sensitive_source");
        return draft;
    }
    return Object.freeze({
        async prepare(current,name,{cases}={}){
            auth(current);
            if(active||pending)throw Error("busy");
            if(typeof name!=="string"||!PATH.test(name))throw Error("invalid_path");
            active=true;
            try{
                const draft=await read(name);
                const syntax=await check(draft.source);
                if(syntax?.status!=="passed"||syntax.exitCode!==0)throw Error("syntax_failed");
                if(astReview(draft.source).status!=="no_obvious_findings"||analyzeDraft(name,draft.source).status!=="no_obvious_findings")throw Error("review_required");
                let functional=null;
                if(cases!==undefined){
                    if(typeof runDraft!=="function")throw Error("runner_unavailable");
                    const fixed=validateCases(cases);
                    const tested=await testCommand(draft.source,fixed,runDraft);
                    if(tested.status!=="passed"||tested.sourceHash!==draft.currentHash)throw Error("publication_test_failed");
                    functional=Object.freeze({suite:tested.suite,caseCount:tested.caseCount,sourceHash:tested.sourceHash,requestHash:tested.requestHash,complete:false});
                }
                const base=await lookup(current,name);
                if(base?.repository!==REPO||base.base!==BASE||typeof base.baseSha!=="string"||!SHA.test(base.baseSha)||base.path!==name||base.absent!==true)throw Error("invalid_base");
                const currentDraft=await read(name);
                if(currentDraft.currentHash!==draft.currentHash)throw Error("draft_conflict");
                const id=crypto.randomBytes(16).toString("hex");
                pending=Object.freeze({id,repository:REPO,base:BASE,baseSha:base.baseSha,branch:"ai-draft/"+id,path:name,sourceHash:draft.currentHash,bytes:Buffer.byteLength(draft.source),commitMessage:"feat: add "+name.split("/").pop().slice(0,-3)+" command",expiresAt:now()+TTL,publication:"not_started",functionalTests:functional?"passed_simulated_context":"not_attested",...(functional?{functional}: {})});
                origin=current.message.key.id;
                return {...pending};
            }finally{active=false;}
        },
        async review(current,id){
            auth(current);
            if(active||!pending||pending.id!==id)throw Error("unknown_plan");
            active=true;
            try{
                const draft=await read(pending.path);
                if(draft.currentHash!==pending.sourceHash){pending=null;throw Error("draft_conflict");}
                auth(current);
                if(!pending||pending.id!==id)throw Error("unknown_plan");
                return {...pending};
            }finally{active=false;}
        },
        async confirmBranch(current,id){
            auth(current);
            if(typeof createBranch!=="function")throw Error("github_write_not_configured");
            if(active||!pending||pending.id!==id||current.message.key.id===origin||current.text!=="confirmar branch "+id)throw Error("invalid_confirmation");
            const plan=pending;active=true;
            // Consume the plan before any external side effect, including uncertain outcomes.
            pending=null;origin=null;
            try{
                const draft=await read(plan.path);
                if(draft.currentHash!==plan.sourceHash)throw Error("draft_conflict");
                const base=await lookup(current,plan.path);
                if(base?.repository!==plan.repository||base.base!==plan.base||base.baseSha!==plan.baseSha||base.path!==plan.path||base.absent!==true)throw Error("base_conflict");
                if(plan.expiresAt<=now())throw Error("unknown_plan");
                const fresh=await read(plan.path);
                if(fresh.currentHash!==plan.sourceHash)throw Error("draft_conflict");
                if(plan.expiresAt<=now())throw Error("unknown_plan");
                let result;
                try{result=await createBranch(current,plan);}catch{result={status:"unconfirmed"};}
                lastBranch=Object.freeze({...plan,publication:result?.status==="created"&&result.branch===plan.branch&&result.baseSha===plan.baseSha?"branch_created":"branch_unconfirmed"});
                branchOrigin=current.message.key.id;commitExpiresAt=now()+TTL;
                return {...lastBranch};
            }finally{active=false;}
        },
        async confirmCommit(current,id){
            auth(current);
            if(typeof writeCommit!=="function")throw Error("github_write_not_configured");
            if(active||!lastBranch||lastBranch.publication!=="branch_created"||lastBranch.id!==id||current.message.key.id===branchOrigin||current.text!=="confirmar commit "+id||commitExpiresAt<=now())throw Error("invalid_commit_confirmation");
            const plan=lastBranch;active=true;
            // Consume the commit authorization before attempting a write.
            lastBranch=Object.freeze({...plan,publication:"commit_aborted"});
            try{
                const draft=await read(plan.path);
                if(draft.currentHash!==plan.sourceHash)throw Error("draft_conflict");
                const base=await lookup(current,plan.path);
                if(base?.repository!==plan.repository||base.base!==plan.base||base.baseSha!==plan.baseSha||base.path!==plan.path||base.absent!==true)throw Error("base_conflict");
                const fresh=await read(plan.path);
                if(fresh.currentHash!==plan.sourceHash)throw Error("draft_conflict");
                if(commitExpiresAt<=now())throw Error("unknown_plan");
                let result;
                lastBranch=Object.freeze({...plan,publication:"commit_unconfirmed"});
                try{result=await writeCommit(current,plan,fresh.source);}catch{result={status:"unconfirmed"};}
                if(result?.status==="committed"&&result.branch===plan.branch&&result.baseSha===plan.baseSha&&result.sourceHash===plan.sourceHash&&typeof result.commitSha==="string"&&SHA.test(result.commitSha)&&result.commitSha!==plan.baseSha)lastBranch=Object.freeze({...plan,publication:"committed",commitSha:result.commitSha});
                if(lastBranch.publication==="committed"){prOrigin=current.message.key.id;prExpiresAt=now()+TTL;}
                return {...lastBranch};
            }finally{active=false;}
        },
        async confirmPullRequest(current,id){
            auth(current);
            if(typeof openPullRequest!=="function")throw Error("github_write_not_configured");
            if(active||!lastBranch||lastBranch.publication!=="committed"||lastBranch.id!==id||current.message.key.id===prOrigin||current.text!=="confirmar pr "+id||prExpiresAt<=now())throw Error("invalid_pr_confirmation");
            const plan=lastBranch;active=true;
            lastBranch=Object.freeze({...plan,publication:"pr_aborted"});
            try{
                const draft=await read(plan.path);
                if(draft.currentHash!==plan.sourceHash)throw Error("draft_conflict");
                if(prExpiresAt<=now())throw Error("unknown_plan");
                lastBranch=Object.freeze({...plan,publication:"pr_unconfirmed"});
                let result;
                try{result=await openPullRequest(current,plan);}catch{result={status:"unconfirmed"};}
                if(result?.status==="opened"&&result.commitSha===plan.commitSha&&result.branch===plan.branch&&Number.isSafeInteger(result.number)&&result.number>0&&result.url==="https://github.com/"+REPO+"/pull/"+result.number)lastBranch=Object.freeze({...plan,publication:"pr_opened",prNumber:result.number,prUrl:result.url});
                else if(["conflict","preflight_unavailable"].includes(result?.status))lastBranch=Object.freeze({...plan,publication:"pr_aborted"});
                return {...lastBranch};
            }finally{active=false;}
        },
        branchStatus(current){
            auth(current);
            return lastBranch?{...lastBranch}:null;
        },
        cancel(current,id){auth(current);if(active||!pending||pending.id!==id)return false;pending=null;return true;}
    });
}
function formatPlan(p){
    return ["Plano de publicação (somente leitura)","Repositório: "+p.repository,"Base: "+p.base,"Commit base: "+p.baseSha,"Nova branch proposta: "+p.branch,"Arquivo: "+p.path,"SHA-256: "+p.sourceHash,"Commit sugerido: "+p.commitMessage,"ID: "+p.id,"Validade: 120s.",p.functionalTests==="passed_simulated_context"?"Testes funcionais: "+p.functional.caseCount+" caso(s) aprovados em contexto simulado. Não valida WhatsApp real.":"Testes funcionais não atestados neste plano.","Nenhuma branch, commit ou PR criado."].join("\n");
}
module.exports={createBaseLookup,lookupBase,createPublicationPlanner,formatPlan};
