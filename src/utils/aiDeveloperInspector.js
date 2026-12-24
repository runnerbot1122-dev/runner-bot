"use strict";
const fs=require("node:fs/promises");
const {constants}=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const vm=require("node:vm");
const TARGETS=Object.freeze({
    ping:"src/commands/member/ping.js",
    menu:"src/commands/menu/menu.js",
    menuia:"src/commands/menu/menuia.js",
    fig:"src/commands/member/fig.js"
});
const MAX_BYTES=24*1024;
function allowed(ctx){
    return ctx?.isOwner===true&&ctx.isGroup===false&&typeof ctx.chat==="string"&&/^[0-9]+@(s\.whatsapp\.net|lid)$/.test(ctx.chat)&&ctx.message?.key?.remoteJid===ctx.chat&&ctx.message.key.fromMe===false;
}
function error(code){return Object.assign(Error(code),{code});}
async function inspect(ctx,target,{root=path.resolve(__dirname,"../..")}={}){
    if(!allowed(ctx))throw error("forbidden");
    if(typeof target!=="string"||!Object.hasOwn(TARGETS,target))throw error("unknown_target");
    const base=await fs.realpath(root);
    const relative=TARGETS[target];
    const file=path.join(base,relative);
    if(await fs.realpath(file)!==file)throw error("unsafe_path");
    const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    let bytes;
    try{
        const stat=await handle.stat();
        if(!stat.isFile()||stat.size>MAX_BYTES)throw error("invalid_file");
        const buffer=Buffer.alloc(MAX_BYTES+1);
        const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
        if(bytesRead>MAX_BYTES||bytesRead!==stat.size)throw error("invalid_file");
        bytes=buffer.subarray(0,bytesRead);
    }finally{await handle.close();}
    const source=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    // Fail closed on common credential markers; only reviewed paths are eligible.
    if(/(?:api[_-]?key|secret|password|authorization|private[_-]?key|process\.env|BEGIN [A-Z ]*PRIVATE KEY|bearer\s)/i.test(source))throw error("sensitive_source");
    let syntax="válida";
    try{new vm.Script(source,{filename:relative});}catch{syntax="inválida";}
    const imports=[...new Set([...source.matchAll(/\brequire\s*\(\s*["']([^"'\r\n]{1,160})["']\s*\)/g)].map(m=>m[1]))].slice(0,20);
    return {target,path:relative,bytes:bytes.length,lines:source.split(/\r?\n/).length,sha256:crypto.createHash("sha256").update(bytes).digest("hex"),syntax,imports,source};
}
function formatReport(report){
    return ["🔎 Inspeção local: "+report.target,"Arquivo: "+report.path,"Linhas: "+report.lines+" | Bytes: "+report.bytes,"Sintaxe JS: "+report.syntax,"SHA-256: "+report.sha256,"Imports diretos: "+(report.imports.join(", ")||"nenhum identificado"),"Somente leitura; nenhuma execução ou alteração de código.","Código (até 45 linhas):",report.source.split(/\r?\n/).slice(0,45).map((line,i)=>String(i+1).padStart(2,"0")+" | "+line).join("\n").slice(0,3500)].join("\n");
}
module.exports={TARGETS,allowed,inspect,formatReport};
