"use strict";
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const MAX_FILES=32,MAX_BYTES=64*1024;
function validate(name){
    if(typeof name!=="string"||name.length>120||! /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:js|cjs|mjs|json|md|txt)$/.test(name))throw Error("invalid_path");
    return name;
}
async function createWorkspace(){
    const root=await fs.mkdtemp(path.join(os.tmpdir(),"agent-workspace-"));
    const files=new Map();
    let closed=false,queue=Promise.resolve();
    function serial(fn){const result=queue.then(fn);queue=result.catch(()=>{});return result;}
    function ensure(){if(closed)throw Error("closed_workspace");}
    return Object.freeze({
        write(name,content){return serial(async()=>{
            ensure();validate(name);
            if(typeof content!=="string"||Buffer.byteLength(content)>MAX_BYTES)throw Error("invalid_content");
            if(!files.has(name)&&files.size>=MAX_FILES)throw Error("file_limit");
            const target=path.join(root,name);
            await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
            await fs.writeFile(target,content,{mode:0o600,flag:files.has(name)?"w":"wx"});
            files.set(name,Buffer.byteLength(content));
        });},
        read(name){return serial(async()=>{ensure();validate(name);if(!files.has(name))throw Error("unknown_file");return fs.readFile(path.join(root,name),"utf8");});},
        list(){return serial(()=>{ensure();return [...files].map(([name,bytes])=>({name,bytes}));});},
        close(){return serial(async()=>{closed=true;await fs.rm(root,{recursive:true,force:true});files.clear();});}
    });
}
module.exports={createWorkspace};
