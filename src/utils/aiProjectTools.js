"use strict";
// Structured developer diagnostics; no process spawning or direct worker access.
const {allowed}=require("./aiDeveloperInspector");
const VIEWS=Object.freeze({
    info:"project info",files:"project files",head:"git head",
    branches:"git branches",history:"git log",dependencies:"npm list",
    dependency_review:"npm inspect"
});
function scope(ctx){
    if(!allowed(ctx)||typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128||typeof ctx.sender!=="string"||!ctx.sender||ctx.sender.length>128)throw Error("forbidden");
    return JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);
}
function plain(v){return v!==null&&typeof v==="object"&&Object.getPrototypeOf(v)===Object.prototype;}
function createProjectTools(ctx,{terminal}={}){
    const owner=scope(ctx);
    if(!terminal||typeof terminal.execute!=="function")throw Error("invalid_terminal");
    const schema={type:"object",properties:{view:{type:"string",enum:Object.keys(VIEWS)}},required:["view"],additionalProperties:false};
    let active=false;
    return Object.freeze({
        list(current){
            try{if(scope(current)!==owner)return [];}catch{return [];}
            return [{name:"query_development_project",description:"Consulta somente leitura do snapshot de desenvolvimento autorizado: info, files, head, branches, history, dependencies, dependency_review. Dependências são versões do lockfile, não instalações. Não executa código nem altera arquivos.",parameters:structuredClone(schema)}];
        },
        async execute(current,request){
            if(scope(current)!==owner)throw Error("forbidden");
            if(!plain(request)||Object.keys(request).length!==2||!Object.hasOwn(request,"name")||!Object.hasOwn(request,"arguments")||request.name!=="query_development_project")throw Error("invalid_request");
            const args=request.arguments;
            if(!plain(args)||Object.keys(args).length!==1||!Object.hasOwn(args,"view")||typeof args.view!=="string"||!Object.hasOwn(VIEWS,args.view))throw Error("invalid_arguments");
            if(active)throw Error("busy");
            active=true;
            try{
                const r=await terminal.execute({...current,text:"\\ "+VIEWS[args.view]});
                if(!r||r.scope!=="development_snapshot"||r.command!==VIEWS[args.view]||typeof r.commit!=="string"||!/^[a-f0-9]{40}$/.test(r.commit)||r.outputTrusted!==false||typeof r.output!=="string"||r.output.length>3000||typeof r.truncated!=="boolean"||r.status!=="passed"||r.exitCode!==0)throw Error("unconfirmed_result");
                return Object.freeze({tool:request.name,view:args.view,commit:r.commit,output:r.output,truncated:r.truncated,outputTrusted:false,status:"completed"});
            }finally{active=false;}
        }
    });
}
module.exports={createProjectTools};
