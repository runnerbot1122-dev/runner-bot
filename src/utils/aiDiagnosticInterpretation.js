"use strict";
const fs=require("node:fs");
const mib=n=>(n/1048576).toFixed(1)+" MiB";
const bytes=n=>Number.isSafeInteger(n)&&n>=0;
function decimal(s){
    if(typeof s!=="string"||!/^\d{1,16}$/.test(s.trim()))return null;
    const n=Number(s.trim());
    return bytes(n)?n:null;
}
function readBounded(file,max){
    const fd=fs.openSync(file,"r");
    try{
        const buf=Buffer.alloc(max+1);
        const n=fs.readSync(fd,buf,0,buf.length,null);
        if(n>max)throw Error("limit");
        return buf.subarray(0,n).toString("utf8");
    }finally{fs.closeSync(fd);}
}
function readCgroupMemory({platform=process.platform,read=readBounded}={}){
    if(platform!=="linux")return null;
    try{
        // Only support a verified cgroup v2 namespace root. No dynamic filesystem paths.
        const membership=read("/proc/self/cgroup",4096);
        if(membership.trim()!=="0::/")return null;
        const mounts=read("/proc/self/mountinfo",131072).split("\n");
        const matches=mounts.filter(line=>{
            const [pre,post]=line.split(" - ");
            const fields=pre?.split(" ");
            return fields?.[3]==="/"&&fields?.[4]==="/sys/fs/cgroup"&&post?.startsWith("cgroup2 ");
        });
        if(matches.length!==1)return null;
        const limit=decimal(read("/sys/fs/cgroup/memory.max",64));
        const current=decimal(read("/sys/fs/cgroup/memory.current",64));
        // A changed limit invalidates the observation. "max" is not a numeric limit.
        const fresh=decimal(read("/sys/fs/cgroup/memory.max",64));
        if(limit===null||limit===0||current===null||fresh!==limit)return null;
        return {scope:"cgroup_v2_root",currentBytes:current,limitBytes:limit};
    }catch{return null;}
}
function interpretResources(evidence){
    if(!evidence||!bytes(evidence.rssBytes)||!bytes(evidence.heapUsedBytes)||!bytes(evidence.heapTotalBytes))return ["Não consegui confirmar as métricas estruturadas de memória."];
    const lines=["RSS é a memória residente do processo; heap é apenas a área de objetos JavaScript."];
    const c=evidence.cgroup;
    if(c?.scope!=="cgroup_v2_root"||!bytes(c.currentBytes)||!bytes(c.limitBytes)||!c.limitBytes){
        lines.push("Para dizer se o consumo está alto, preciso do limite de memória e do uso total verificável da hospedagem.");
        return lines;
    }
    const pct=c.currentBytes/c.limitBytes*100;
    lines.push("Memória do cgroup: "+mib(c.currentBytes)+" de "+mib(c.limitBytes)+" ("+pct.toFixed(1)+"%).");
    if(pct>=90)lines.push("Atenção: uso próximo ou acima do limite observado (90% ou mais). Confira a tendência e possíveis picos.");
    else if(pct>=80)lines.push("Atenção: uso elevado pelo critério indicativo de 80%; acompanhe a evolução.");
    else lines.push("Uso abaixo do limiar indicativo de 80% nesta leitura.");
    lines.push("O limite de memória observado é local ao cgroup; limites de ancestrais ou do provedor podem ser menores. Os limiares são indicativos, não um diagnóstico de saúde. Uma leitura isolada não confirma vazamento de memória.");
    return lines;
}
module.exports={readCgroupMemory,interpretResources};
