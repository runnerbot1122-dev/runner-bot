"use strict";
const {allowed}=require("./aiDeveloperInspector");
const REPO="runnerbot1122-dev/runner-bot";
const VIEWS=Object.freeze({
    repo:"",
    branches:"/branches?per_page=5",
    commits:"/commits?per_page=5",
    ci:"/actions/runs?per_page=5"
});
function fail(code){return Object.assign(Error(code),{code});}
function clean(value,max=100){return String(value??"").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g," ").slice(0,max);}
function summarize(view,data){
    if(view==="repo")return ["Repositório: "+REPO,"Branch padrão: "+clean(data.default_branch),"Privado: "+(data.private===true?"sim":"não"),"Atualizado: "+clean(data.updated_at)];
    if(view==="branches"&&Array.isArray(data))return data.slice(0,5).map(b=>clean(b.name)+" | "+clean(b.commit?.sha,12));
    if(view==="commits"&&Array.isArray(data))return data.slice(0,5).map(c=>clean(c.sha,12)+" | "+clean(c.commit?.committer?.date));
    if(view==="ci"&&Array.isArray(data.workflow_runs))return data.workflow_runs.slice(0,5).map(r=>clean(r.name)+" | "+clean(r.head_branch)+" | "+clean(r.status)+" / "+clean(r.conclusion||"pendente")+" | ID "+clean(r.id,20));
    throw fail("invalid_response");
}
function createClient({request=fetch,token=()=>process.env.BOT_GITHUB_READ_TOKEN}={}){
    let active=false;
    return async function query(ctx,view){
        if(!allowed(ctx))throw fail("forbidden");
        if(typeof view!=="string"||!Object.hasOwn(VIEWS,view))throw fail("unknown_view");
        if(active)throw fail("busy");
        const credential=String(token()||"").trim();
        if(!credential)throw fail("not_configured");
        active=true;
        try{
            const response=await request("https://api.github.com/repos/"+REPO+VIEWS[view],{
                method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),
                headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+credential,"X-GitHub-Api-Version":"2022-11-28","User-Agent":"bot-developer-agent"}
            });
            if(!response.ok)throw fail(response.status===429||response.status===403?"access_or_limit":"github_unavailable");
            const reader=response.body.getReader();
            let size=0;const chunks=[];
            try{
                while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512*1024)throw fail("response_too_large");chunks.push(Buffer.from(value));}
            }finally{await reader.cancel().catch(()=>{});}
            const data=JSON.parse(Buffer.concat(chunks).toString("utf8"));
            return {view,lines:summarize(view,data)};
        }finally{active=false;}
    };
}
const query=createClient();
function formatReport(result){return ["GitHub — "+REPO,"Consulta: "+result.view,...(result.lines.length?result.lines:["Nenhum resultado."]),"Somente leitura; até cinco resultados por consulta."].join("\n");}
module.exports={VIEWS,createClient,query,formatReport};
