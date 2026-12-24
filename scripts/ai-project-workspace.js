"use strict";
// Trusted development checkout only. No WhatsApp routing or untrusted checkout paths.
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const exec=promisify(execFile);
const MAX_FILES=2500,MAX_FILE=2*1024*1024,MAX_TOTAL=32*1024*1024;
const SHA=/^[a-f0-9]{40}$/;
const ROOTS=new Set(["index.js","package.json","package-lock.json","README.md"]);
const DIRS=new Set(["src","tests","scripts","figurinha-com-som","docs"]);
const BLOCK=new Set(["sessions","session","storage","node_modules","config","credentials","secrets","temp_backup","auth","auth_info"]);
function eligible(name){
    if(typeof name!=="string"||name.length>220)return false;
    const parts=name.split("/");
    if(parts.some(p=>! /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(p)||BLOCK.has(p.toLowerCase())||/(?:secret|credential|token|password|private[-_]?key|auth[-_]?state)/i.test(p)))return false;
    if(parts.length===1)return ROOTS.has(name);
    return DIRS.has(parts[0])&&/\.(?:js|cjs|mjs|json|md|txt)$/i.test(name);
}
async function createProjectSnapshot({repository,commit}={}){
    if(typeof repository!=="string"||!path.isAbsolute(repository)||typeof commit!=="string"||!SHA.test(commit))throw Error("invalid_snapshot_request");
    const env={PATH:process.env.PATH||"/usr/bin:/bin",LANG:"C",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",GIT_NO_REPLACE_OBJECTS:"1",GIT_TERMINAL_PROMPT:"0",GIT_OPTIONAL_LOCKS:"0"};
    const git=async(args,maxBuffer=8*1024*1024)=>(await exec("git",["-C",repository,...args],{env,encoding:"buffer",timeout:10000,maxBuffer})).stdout;
    const resolved=(await git(["rev-parse","--verify",commit+"^{commit}"])).toString("utf8").trim();
    if(resolved!==commit)throw Error("invalid_commit");
    const tree=await git(["ls-tree","-r","-z","--full-tree",commit]);
    const entries=[];
    for(const record of tree.toString("utf8").split("\0")){
        if(!record)continue;
        const m=/^(100644|100755) blob ([a-f0-9]{40})\t([^\t\r\n]+)$/.exec(record);
        if(!m||!eligible(m[3]))continue;
        entries.push({name:m[3],oid:m[2]});
        if(entries.length>MAX_FILES)throw Error("file_limit");
    }
    if(!entries.some(e=>e.name==="package.json"))throw Error("missing_manifest");
    const root=await fs.mkdtemp(path.join(os.tmpdir(),"agent-project-"));
    const manifest=[];let total=0,closed=false;
    try{
        for(const entry of entries){
            const bytes=await git(["cat-file","blob",entry.oid],MAX_FILE+1);
            if(bytes.length>MAX_FILE||total+bytes.length>MAX_TOTAL)throw Error("snapshot_limit");
            // Do not import symlinks, Git metadata, executable permissions or untracked files.
            const target=path.join(root,entry.name);
            await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
            await fs.writeFile(target,bytes,{flag:"wx",mode:0o600});
            total+=bytes.length;
            manifest.push(Object.freeze({name:entry.name,bytes:bytes.length,sha256:crypto.createHash("sha256").update(bytes).digest("hex")}));
        }
        const files=new Map(manifest.map(e=>[e.name,e]));
        return Object.freeze({
            commit,
            list(){if(closed)throw Error("closed_snapshot");return manifest.slice();},
            async read(name){
                if(closed)throw Error("closed_snapshot");
                if(!files.has(name))throw Error("unknown_file");
                const bytes=await fs.readFile(path.join(root,name));
                if(crypto.createHash("sha256").update(bytes).digest("hex")!==files.get(name).sha256)throw Error("snapshot_conflict");
                return bytes.toString("utf8");
            },
            async close(){closed=true;await fs.rm(root,{recursive:true,force:true});}
        });
    }catch(e){await fs.rm(root,{recursive:true,force:true});throw e;}
}
module.exports={createProjectSnapshot,eligible};
