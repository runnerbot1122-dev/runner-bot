"use strict";
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {execFile}=require("node:child_process");
const {inspect,allowed,TARGETS}=require("./aiDeveloperInspector");
let active=0;
function fail(code){return Object.assign(Error(code),{code});}
function checkSyntax(file,cwd){
    return new Promise((resolve,reject)=>{
        execFile(process.execPath,["--check",file],{
            cwd,env:{LANG:"C",LC_ALL:"C",HOME:cwd,TMPDIR:cwd},
            timeout:5000,maxBuffer:16384,windowsHide:true,shell:false
        },(error,stdout,stderr)=>{
            if(!error)return resolve({status:"passed",exitCode:0});
            if(error.killed||error.code==="ERR_CHILD_PROCESS_STDIO_MAXBUFFER"||typeof error.code!=="number")return reject(fail("check_unavailable"));
            // Only return a bounded diagnostic from the copied source.
            const diagnostic=String(stderr||"").replaceAll(cwd,"<workspace>").slice(0,1200);
            resolve({status:"failed",exitCode:error.code,diagnostic});
        });
    });
}
async function runCheck(ctx,target,options={}){
    if(!allowed(ctx))throw fail("forbidden");
    if(typeof target!=="string"||!Object.hasOwn(TARGETS,target))throw fail("unknown_target");
    if(active>=2)throw fail("busy");
    active++;
    let cwd;
    try{
        const report=await inspect(ctx,target,options);
        cwd=await fs.mkdtemp(path.join(os.tmpdir(),"bot-check-"));
        const file=path.join(cwd,"source.cjs");
        await fs.writeFile(file,report.source,{flag:"wx",mode:0o600});
        const result=await checkSyntax(file,cwd);
        return {target,path:report.path,sha256:report.sha256,...result};
    }finally{
        try{if(cwd)await fs.rm(cwd,{recursive:true,force:true});}finally{active--;}
    }
}
function formatCheck(result){
    return ["🛠️ Verificação de sintaxe: "+result.target,"Arquivo: "+result.path,"Operação: node --check","Resultado: "+(result.status==="passed"?"APROVADO":"FALHOU"),"Código de saída: "+result.exitCode,"SHA-256: "+result.sha256,result.diagnostic||"Nenhum erro de sintaxe encontrado.","Apenas análise sintática; não executa o código nem comprova seu funcionamento."].join("\n");
}
module.exports={runCheck,formatCheck};
