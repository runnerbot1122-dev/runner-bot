"use strict";
const {allowed}=require("./aiDeveloperInspector");
const REPO="runnerbot1122-dev/runner-bot",BASE="feat/ai-terminal-v2";
const ID=/^[a-f0-9]{32}$/,SHA=/^[a-f0-9]{40}$/;
function createRecovery({request=fetch,token=()=>process.env.BOT_GITHUB_READ_TOKEN}={}){
    let active=false;
    return async function recover(ctx,id){
        if(!allowed(ctx)||ctx.sender!==ctx.chat)throw Error("forbidden");
        if(typeof id!=="string"||!ID.test(id))throw Error("invalid_publication_id");
        if(active)throw Error("busy");
        const credential=String(token()||"").trim();
        if(!credential)throw Error("github_not_configured");
        active=true;
        const branch="ai-draft/"+id;
        async function get(suffix){
            const res=await request("https://api.github.com/repos/"+REPO+suffix,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+credential,"X-GitHub-Api-Version":"2022-11-28","User-Agent":"bot-developer-agent"}});
            if(!res.ok||!res.body){if(res.body)await res.body.cancel().catch(()=>{});throw Error("recovery_unavailable");}
            const reader=res.body.getReader(),chunks=[];let bytes=0;
            try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1048576)throw Error("response_limit");chunks.push(Buffer.from(value));}}
            finally{await reader.cancel().catch(()=>{});}
            return JSON.parse(Buffer.concat(chunks).toString("utf8"));
        }
        try{
            const ref=await get("/git/ref/heads/"+branch);
            const sha=ref?.object?.sha;
            if(ref?.ref!=="refs/heads/"+branch||ref.object?.type!=="commit"||typeof sha!=="string"||!SHA.test(sha))throw Error("recovery_unconfirmed");
            const list=await get("/pulls?state=all&head="+encodeURIComponent("runnerbot1122-dev:"+branch)+"&base="+encodeURIComponent(BASE)+"&per_page=30");
            if(!Array.isArray(list)||list.length>=30)throw Error("recovery_unconfirmed");
            if(list.some(p=>!Number.isSafeInteger(p?.number)||p.number<1||p.head?.ref!==branch||p.head?.repo?.full_name!==REPO||p.base?.ref!==BASE||p.base?.repo?.full_name!==REPO||typeof p.head?.sha!=="string"||!SHA.test(p.head.sha)||!["open","closed"].includes(p.state)||p.html_url!=="https://github.com/"+REPO+"/pull/"+p.number))throw Error("recovery_unconfirmed");
            const fresh=await get("/git/ref/heads/"+branch);
            if(fresh?.ref!==ref.ref||fresh.object?.type!=="commit"||fresh.object.sha!==sha)throw Error("recovery_unconfirmed");
            return {branch,headSha:sha,prs:list.map(p=>({number:p.number,url:p.html_url,state:p.state,draft:p.draft===true,headSha:p.head.sha,headMatches:p.head.sha===sha})),reviewAttested:false,writeAuthorized:false};
        }finally{active=false;}
    };
}
const recoverPublication=createRecovery();
function formatRecovery(r){
    return ["GitHub — recuperação somente leitura","Branch: "+r.branch,"HEAD observado: "+r.headSha,...(r.prs.length?r.prs.slice(0,10).map(p=>"PR #"+p.number+" | "+p.state+(p.draft?" | rascunho":"")+" | "+(p.headMatches?"HEAD correspondente":"HEAD diferente")+"\n"+p.url):["Nenhum PR correspondente encontrado."]),"O resultado não recupera aprovações anteriores nem autoriza novas escritas."].join("\n");
}
module.exports={createRecovery,recoverPublication,formatRecovery};
