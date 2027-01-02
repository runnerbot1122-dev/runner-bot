"use strict";
const {allowed}=require("./aiDeveloperInspector");
const {readCgroupMemory}=require("./aiDiagnosticInterpretation");
const VIEWS=Object.freeze({status:true,resources:true,version:true});
function safe(value){return typeof value==="string"&&/^[a-zA-Z0-9_.-]{1,100}$/.test(value)?value:"indisponível";}
function snapshot(ctx,view,{runtime=process,env=process.env,readMemory=()=>readCgroupMemory({platform:runtime.platform})}={}){
    if(!allowed(ctx))throw Object.assign(Error("forbidden"),{code:"forbidden"});
    if(typeof view!=="string"||!Object.hasOwn(VIEWS,view))throw Object.assign(Error("unknown_view"),{code:"unknown_view"});
    const provider=env.RUNNER_HOST==="altare"?"Altare":env.RAILWAY_SERVICE_ID?"Railway":env.RENDER==="true"?"Render":env.FLY_APP_NAME?"Fly.io":"Não identificado";
    if(view==="status")return {view,evidence:{uptimeSeconds:Math.floor(runtime.uptime())},lines:["Processo: respondendo","Hospedagem (indicador local): "+provider,"Uptime do processo: "+Math.floor(runtime.uptime())+" s","Não comprova disponibilidade externa ou saúde do provedor."]};
    if(view==="resources"){
        const m=runtime.memoryUsage(),cpu=runtime.cpuUsage(),mb=n=>(n/1048576).toFixed(1)+" MiB";
        return {view,evidence:{rssBytes:m.rss,heapUsedBytes:m.heapUsed,heapTotalBytes:m.heapTotal,cgroup:readMemory()},lines:["RSS: "+mb(m.rss),"Heap utilizado: "+mb(m.heapUsed),"Heap total: "+mb(m.heapTotal),"CPU acumulada (usuário): "+(cpu.user/1000000).toFixed(2)+" s","CPU acumulada (sistema): "+(cpu.system/1000000).toFixed(2)+" s","Métricas do processo, não da conta ou do contêiner inteiro."]};
    }
    const sha=env.BOT_BUILD_COMMIT||env.RAILWAY_GIT_COMMIT_SHA||env.RENDER_GIT_COMMIT||"";
    return {view,evidence:{nodeVersion:safe(runtime.version)},lines:["Node.js: "+safe(runtime.version),"Plataforma: "+safe(runtime.platform),"Arquitetura: "+safe(runtime.arch),"Commit informado pela hospedagem: "+(/^[a-f0-9]{40}$/i.test(sha)?sha:"indisponível")]};
}
function formatReport(result){return ["Hospedagem — diagnóstico local",...result.lines,"Somente leitura."].join("\n");}
module.exports={VIEWS,snapshot,formatReport};
