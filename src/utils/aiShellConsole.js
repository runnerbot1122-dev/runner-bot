"use strict";
const {allowed}=require("./aiDeveloperInspector");
const {checkSource}=require("./aiExecutionEngine");
const {normalizeResult}=require("./aiConsoleResult");
const PATH=/^src\/commands\/(?:member|menu)\/[a-z][a-z0-9_-]{0,39}\.js$/;
function identity(ctx){
    if(!allowed(ctx)||typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128||typeof ctx.sender!=="string"||!ctx.sender||ctx.sender.length>128)throw Error("forbidden");
    return JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);
}
function parseShell(text){
    if(typeof text!=="string"||text.length>256)throw Error("invalid_shell_request");
    const m=/^\\[ \t]+(help|pwd|ls|cat|sha256|check)(?:[ \t]+([^ \t\r\n]+))?[ \t]*$/.exec(text);
    if(!m||/[\r\n]/.test(text))throw Error("invalid_shell_request");
    const [,command,file]=m;
    const needsFile=["cat","sha256","check"].includes(command);
    if(needsFile?(!file||!PATH.test(file)):file!==undefined)throw Error("invalid_shell_request");
    return {command,file};
}
function createShellConsole(ctx,{manager,check=checkSource}={}){
    const owner=identity(ctx);
    if(!manager||typeof manager.read!=="function"||typeof manager.list!=="function"||typeof check!=="function")throw Error("invalid_workspace");
    let active=false;
    return Object.freeze({
        async execute(current){
            if(identity(current)!==owner)throw Error("forbidden");
            const {command,file}=parseShell(current.text);
            if(active)throw Error("busy");
            active=true;
            try{
                let result;
                if(command==="help")result={status:"passed",exitCode:0,output:"help\npwd\nls\ncat <arquivo>\nsha256 <arquivo>\ncheck <arquivo>\nSomente rascunhos do workspace; check não executa código."};
                else if(command==="pwd")result={status:"passed",exitCode:0,output:"/workspace (virtual)"};
                else if(command==="ls"){
                    const entries=await manager.list();
                    result={status:"passed",exitCode:0,output:entries.map(e=>e.name+(e.changed?" [alterado]":"")).join("\n")||"(workspace vazio)"};
                }else{
                    const entry=await manager.read(file);
                    if(command==="cat")result={status:"passed",exitCode:0,output:entry.source};
                    else if(command==="sha256")result={status:"passed",exitCode:0,output:entry.currentHash+"  "+file};
                    else{
                        const r=await check(entry.source);
                        result={status:r.status,exitCode:r.exitCode,output:r.output};
                    }
                }
                return Object.freeze({...normalizeResult(result),command,...(file?{file}:{}),scope:"virtual_workspace"});
            }finally{active=false;}
        }
    });
}
module.exports={parseShell,createShellConsole};
