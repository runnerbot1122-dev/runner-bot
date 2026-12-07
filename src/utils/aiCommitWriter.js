"use strict";
const crypto=require("node:crypto");
const {allowed}=require("./aiDeveloperInspector");
const REPO="runnerbot1122-dev/runner-bot",BASE="feat/ai-terminal-v2";
const SHA=/^[a-f0-9]{40}$/,ID=/^[a-f0-9]{32}$/,PATH=/^src\/commands\/(?:member|menu)\/[a-z][a-z0-9_-]{0,39}\.js$/;
const QUERY="mutation PublishDraft($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { clientMutationId commit { oid parents(first: 2) { nodes { oid } } } } }";
function createCommitWriter({request=fetch,token=()=>process.env.BOT_GITHUB_WRITE_TOKEN}={}){
    let active=false;
    return async function writeCommit(ctx,plan,source){
        if(!allowed(ctx)||ctx.sender!==ctx.chat||typeof ctx.sessionId!=="string"||!ctx.sessionId)throw Error("forbidden");
        if(!plan||plan.repository!==REPO||plan.base!==BASE||plan.publication!=="branch_created"||typeof plan.id!=="string"||!ID.test(plan.id)||plan.branch!=="ai-draft/"+plan.id||typeof plan.baseSha!=="string"||!SHA.test(plan.baseSha)||typeof plan.path!=="string"||!PATH.test(plan.path)||plan.commitMessage!=="feat: add "+plan.path.split("/").pop().slice(0,-3)+" command")throw Error("invalid_plan");
        if(typeof source!=="string"||!source.trim()||Buffer.byteLength(source)>8192||Buffer.from(source,"utf8").toString("utf8")!==source||crypto.createHash("sha256").update(source,"utf8").digest("hex")!==plan.sourceHash)throw Error("draft_conflict");
        if(active)throw Error("busy");
        const credential=String(token()||"").trim();
        if(!credential)throw Error("github_write_not_configured");
        active=true;
        try{
            const response=await request("https://api.github.com/graphql",{
                method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
                headers:{Authorization:"Bearer "+credential,"Content-Type":"application/json","User-Agent":"bot-developer-agent"},
                body:JSON.stringify({query:QUERY,variables:{input:{
                    branch:{repositoryNameWithOwner:REPO,branchName:plan.branch},
                    expectedHeadOid:plan.baseSha,clientMutationId:plan.id,
                    message:{headline:plan.commitMessage},
                    fileChanges:{additions:[{path:plan.path,contents:Buffer.from(source,"utf8").toString("base64")}]}
                }}})
            });
            if(!response.ok||!response.body){if(response.body)await response.body.cancel().catch(()=>{});return {status:"unconfirmed"};}
            const reader=response.body.getReader(),chunks=[];let bytes=0;
            try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536)throw Error("response_limit");chunks.push(Buffer.from(value));}}
            finally{await reader.cancel().catch(()=>{});}
            const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
            const result=body?.data?.createCommitOnBranch,commit=result?.commit;
            if(body.errors?.length||result?.clientMutationId!==plan.id||typeof commit?.oid!=="string"||!SHA.test(commit.oid)||commit.oid===plan.baseSha||commit.parents?.nodes?.length!==1||commit.parents.nodes[0]?.oid!==plan.baseSha)return {status:"unconfirmed"};
            return {status:"committed",branch:plan.branch,commitSha:commit.oid,baseSha:plan.baseSha,sourceHash:plan.sourceHash};
        }catch{return {status:"unconfirmed"};}
        finally{active=false;}
    };
}
const writeCommit=createCommitWriter();
module.exports={createCommitWriter,writeCommit};
