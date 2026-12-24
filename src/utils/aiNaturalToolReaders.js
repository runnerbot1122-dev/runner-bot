"use strict";
const {inspect,TARGETS}=require("./aiDeveloperInspector");
const {runCheck}=require("./aiTerminalSandbox");
const {query}=require("./aiGitHubClient");
const {check,formatReport}=require("./aiLiveUpdate");
const SHA=/^[a-f0-9]{64}$/;
function createDiagnosticReaders({inspectSource=inspect,syntaxCheck=runCheck,githubQuery=query,updateCheck=check}={}){
    return async function read(ctx,step){
        const args=step.arguments;
        if(step.name==="inspect_code"){
            const r=await inspectSource(ctx,args.target);
            if(r?.target!==args.target||r.path!==TARGETS[args.target]||!SHA.test(r.sha256)||!Number.isSafeInteger(r.lines)||r.lines<1||!Number.isSafeInteger(r.bytes)||r.bytes<0||!["válida","inválida"].includes(r.syntax))throw Error("invalid_result");
            return {lines:["Arquivo: "+r.path,"Linhas: "+r.lines+" | Bytes: "+r.bytes,"Sintaxe preliminar: "+r.syntax,"SHA-256: "+r.sha256,"Inspeção estática; não comprova funcionamento."]};
        }
        if(step.name==="check_code_syntax"){
            const r=await syntaxCheck(ctx,args.target);
            if(r?.target!==args.target||r.path!==TARGETS[args.target]||!SHA.test(r.sha256)||!["passed","failed"].includes(r.status)||!Number.isInteger(r.exitCode)||(r.status==="passed")!==(r.exitCode===0))throw Error("invalid_result");
            return {lines:["Sintaxe de "+args.target+": "+(r.status==="passed"?"aprovada":"falhou"),"SHA-256: "+r.sha256,"Somente node --check; não executa o comando."],finding:r.status==="failed"};
        }
        if(step.name==="query_github"){
            const r=await githubQuery(ctx,args.view);
            if(r?.view!==args.view||!Array.isArray(r.lines)||r.lines.length>5||r.lines.some(l=>typeof l!=="string"||l.length>600))throw Error("invalid_result");
            return {lines:[...(r.lines.length?r.lines:["Nenhum resultado."]),"Até cinco registros; não comprova aprovação do commit atual."]};
        }
        if(step.name==="check_update"){
            const r=await updateCheck(ctx);
            if(!/^[a-f0-9]{40}$/.test(r?.installed)||!/^[a-f0-9]{40}$/.test(r.candidate)||!["current","diverged","review_required"].includes(r.status)||!["not_checked","incomplete","observed_success","not_approved"].includes(r.ci))throw Error("invalid_result");
            return {lines:formatReport(r).split("\n")};
        }
        throw Error("unsupported_tool");
    };
}
function diagnosticGoal(text,botName){
    if(typeof text!=="string"||Buffer.byteLength(text)>300||/[\u0000-\u001f\u007f]/.test(text))return null;
    const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
    let t=norm(text).replace(/^(?:ei|oi|opa|e ai|fala)[ ,!:\-]+/,"");
    const name=norm(botName);
    if(name&&t.startsWith(name)&&/^[ ,!:\-]/.test(t.slice(name.length)))t=t.slice(name.length).replace(/^[ ,!:\-]+/,"");
    t=t.replace(/^@\d{5,20}[ ,!:\-]+/,"").replace(/[.!?]+$/,"").trim();
    if(!/^(?:quero saber|queria saber|me (?:diz|diga|mostra|mostre|informa|informe)|mostra|mostre|consulta|consulte|verifica|verifique|checa|cheque|qual|quanto|como esta|diagnostico|diagnosticar|analisa|analise|inspeciona|inspecione|lista|liste)\b/.test(t))return null;
    if(/\b(?:nao|nunca|exemplo|hipotetico|simula\w*|reinic\w*|deslig\w*|alter\w*|apag\w*|delet\w*|instal\w*|execut\w*|publi\w*|token|senha|credencia\w*|segredo|chave|ignore|ignora|instrucoes)\b/.test(t)||/[;{}<>"\x60]/.test(t))return null;
    const ids=[];
    if(/\b(?:github|repositorio|workflows?|ci|commits?|branches?)\b/.test(t)){
        if(/\b(?:ci|workflows?|actions|testes)\b/.test(t))ids.push("github_ci");
        if(/\bcommits?\b/.test(t))ids.push("github_commits");
        if(/\bbranches?\b/.test(t))ids.push("github_branches");
        if(!ids.length)ids.push("github_repo");
    }
    if(/\b(?:atualizacoes|atualizacao|updates?)\b/.test(t))ids.push("update");
    for(const target of Object.keys(TARGETS)){
        if(!new RegExp("\\b"+target+"\\b").test(t))continue;
        if(/\b(?:codigo|sintaxe|diagnostico|diagnosticar|analisa|analise|inspeciona|inspecione)\b/.test(t)){
            if(/\b(?:codigo|diagnostico|diagnosticar|analisa|analise|inspeciona|inspecione)\b/.test(t))ids.push("inspect_"+target);
            if(/\b(?:sintaxe|diagnostico|diagnosticar)\b/.test(t))ids.push("syntax_"+target);
        }
    }
    return ids.length?ids:null;
}
module.exports={createDiagnosticReaders,diagnosticGoal};
