"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {isBuiltin}=require("node:module");
const {projectContext}=require("./aiProjectContext");
const manifest=require("../../package.json");
const ROOT=path.resolve(__dirname,"../..");
const DIRS=["src/core","src/utils","src/commands/member","src/commands/menu"];
const FILE=/^[a-zA-Z0-9_-]{1,100}\.(?:js|cjs|json)$/;
const TARGET=/^src\/commands\/(?:member|menu)\/[a-z][a-z0-9_-]{0,39}\.js$/;
function buildIndex(){
    const files=new Set();
    for(const dir of DIRS){
        const absolute=path.join(ROOT,dir);
        if(fs.realpathSync(absolute)!==absolute||!fs.lstatSync(absolute).isDirectory())throw Error("architecture_unavailable");
        for(const entry of fs.readdirSync(absolute,{withFileTypes:true})){
            if(entry.isFile()&&FILE.test(entry.name)){
                files.add(dir+"/"+entry.name);
                if(files.size>3000)throw Error("architecture_limit");
            }
        }
    }
    return files;
}
// Lexical diagnostics for direct literal references only. No parsing, require(), or execution of drafts.
function analyzeDraft(name,source){
    if(typeof name!=="string"||!TARGET.test(name)||typeof source!=="string"||Buffer.byteLength(source)>65536)throw Error("invalid_source");
    const files=buildIndex(),context=projectContext().commandContract.context;
    const warnings=[],seen=new Set();
    function warn(code,reference){
        const key=code+":"+reference;
        if(!seen.has(key)&&warnings.length<25){seen.add(key);warnings.push({code,reference});}
    }
    if(!/\bmodule\s*\.\s*exports\s*=\s*\{/.test(source))warn("export_unverified","module.exports");
    if(!/\bname\s*:/.test(source))warn("name_unverified","name");
    if(!/\bexecute\s*(?::|\()/.test(source))warn("execute_unverified","execute");
    if(files.has(name))warn("existing_path","target");
    let references=0;
    for(const match of source.matchAll(/\brequire\s*\(\s*(["'])([a-zA-Z0-9_@.:/-]{1,160})\1\s*\)/g)){
        if(++references>100){warn("reference_limit","require");break;}
        const ref=match[2];
        if(ref.startsWith("/")||ref.includes(":")&&!isBuiltin(ref))warn("reference_unreviewed",ref);
        else if(ref.startsWith(".")){
            const dest=path.posix.normalize(path.posix.join(path.posix.dirname(name),ref));
            if(![dest,dest+".js",dest+".cjs",dest+".json"].some(p=>files.has(p)))warn("internal_reference_unverified",ref);
            else warn("internal_reference_review",ref);
        }else if(isBuiltin(ref))warn("builtin_review",ref);
        else{
            const parts=ref.split("/"),pkg=ref.startsWith("@")?parts.slice(0,2).join("/"):parts[0];
            if(!Object.hasOwn(manifest.dependencies||{},pkg))warn("dependency_undeclared",pkg);
            else warn("dependency_review",pkg);
        }
    }
    for(const match of source.matchAll(/\bctx\s*\.\s*([a-zA-Z_$][a-zA-Z0-9_$]{0,79})/g)){
        if(!Object.hasOwn(context,match[1]))warn("context_unreviewed",match[1]);
    }
    return Object.freeze({kind:"lexical_advisory",status:warnings.length?"review_required":"no_obvious_findings",warnings,referenceCount:Math.min(references,100),executed:false,complete:false});
}
function formatArchitecture(report){
    return ["Análise estática indicativa (não é validação funcional):",...report.warnings.map(w=>w.code+": "+w.reference),...(report.warnings.length?[]:["Nenhum alerta nos padrões reconhecidos."]),"Referências dinâmicas, aliases e semântica ainda exigem revisão."].join("\n");
}
module.exports={analyzeDraft,formatArchitecture};
