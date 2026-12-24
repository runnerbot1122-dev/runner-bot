"use strict";
// Dedicated development host only. No handler imports, remote endpoint or raw shell.
const {allowed}=require("../src/utils/aiDeveloperInspector");
const {normalizeResult}=require("../src/utils/aiConsoleResult");
const {inspectNpmSnapshot}=require("../src/utils/aiNpmOperations");
const {createProjectSnapshot}=require("./ai-project-workspace");
const {createGitOperations}=require("./ai-git-operations");
const {testProjectSnapshot}=require("./ai-project-test-runner");
const SHA=/^[a-f0-9]{40}$/;
function identity(ctx){
    if(!allowed(ctx)||typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128||typeof ctx.sender!=="string"||!ctx.sender||ctx.sender.length>128)throw Error("forbidden");
    return JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);
}
function parseTerminal(text){
    if(typeof text!=="string"||text.length>256||/[\r\n]/.test(text))throw Error("invalid_terminal_request");
    const m=/^\\[ \t]+(project[ \t]+info|project[ \t]+files|git[ \t]+head|git[ \t]+branches|git[ \t]+log|git[ \t]+compare|npm[ \t]+list|npm[ \t]+inspect|test[ \t]+core)(?:[ \t]+([a-f0-9]{40}))?[ \t]*$/.exec(text);
    if(!m)throw Error("invalid_terminal_request");
    const command=m[1].replace(/[ \t]+/g," "),target=m[2];
    if((command==="git compare")!==Boolean(target))throw Error("invalid_terminal_request");
    return {command,target};
}
let openSessions=0;
async function createProjectTerminal(ctx,{repository,commit,runTests=testProjectSnapshot}={}){
    const owner=identity(ctx);
    if(typeof commit!=="string"||!SHA.test(commit))throw Error("invalid_commit");
    if(typeof runTests!=="function")throw Error("invalid_runner");
    if(openSessions>=2)throw Error("busy");
    const git=createGitOperations({repository});
    openSessions++;
    let snapshot;
    try{snapshot=await createProjectSnapshot({repository,commit});}
    catch(e){openSessions--;throw e;}
    let active=false,closed=false;
    const success=output=>({status:"passed",exitCode:0,output});
    return Object.freeze({
        async execute(current){
            if(identity(current)!==owner)throw Error("forbidden");
            if(closed)throw Error("closed_terminal");
            const {command,target}=parseTerminal(current.text);
            if(active)throw Error("busy");
            active=true;
            try{
                let result;
                switch(command){
                    case "project info":{
                        const files=snapshot.list();
                        result=success("Commit: "+commit+"\nArquivos: "+files.length+"\nBytes: "+files.reduce((n,f)=>n+f.bytes,0)+"\nSnapshot somente leitura.");
                        break;
                    }
                    case "project files":result=success(snapshot.list().map(f=>f.name).join("\n"));break;
                    case "git head":result=success("HEAD local: "+(await git.head()).commit+"\nBase da sessão: "+commit);break;
                    case "git branches":{
                        const r=await git.branches();
                        result=success(r.branches.map(b=>b.name+" "+b.commit).join("\n")+(r.possiblyTruncated?"\n[Limite de branches]":""));break;
                    }
                    case "git log":result=success((await git.history(commit)).commits.join("\n"));break;
                    case "git compare":{
                        const r=await git.compare(commit,target);
                        result=success("Base: "+commit+"\nDestino: "+target+"\n"+(r.changes.map(c=>c.status+" "+c.name).join("\n")||"(sem alterações elegíveis)")+"\nOmitidos: "+r.omitted);break;
                    }
                    case "npm list":{
                        const r=await inspectNpmSnapshot(snapshot);
                        result=success("Versões do lockfile (não instalação):\n"+r.direct.map(d=>d.name+"@"+(d.lockedVersion||"indisponível")).join("\n"));break;
                    }
                    case "npm inspect":{
                        const r=await inspectNpmSnapshot(snapshot);
                        result=success("Manifesto coincide: "+(r.rootMatches?"sim":"não")+"\n"+Object.entries(r.summary).map(([k,v])=>k+": "+v).join("\n"));break;
                    }
                    case "test core":{
                        const r=await runTests(snapshot);
                        if(r?.commit!==commit||r.fullSuite!==false||r.suite!=="workspace-core")throw Error("invalid_test_result");
                        result={status:r.status,exitCode:r.exitCode,output:"Suíte selecionada: workspace-core (não npm test completo)\n"+r.output};break;
                    }
                }
                return Object.freeze({...normalizeResult(result),command,commit,scope:"development_snapshot"});
            }finally{active=false;}
        },
        async close(current){
            if(identity(current)!==owner)throw Error("forbidden");
            if(closed)return;
            if(active)throw Error("busy");
            closed=true;
            try{await snapshot.close();}finally{openSessions--;}
        }
    });
}
module.exports={parseTerminal,createProjectTerminal};
