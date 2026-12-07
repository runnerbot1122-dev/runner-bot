"use strict";
const {spawn}=require("node:child_process");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
let active=0;
async function checkSource(source){
    if(typeof source!=="string"||Buffer.byteLength(source)>65536)throw Error("invalid_source");
    if(active>=2)throw Error("busy");
    active++;
    let root;
    try{
        root=await fs.mkdtemp(path.join(os.tmpdir(),"agent-exec-"));
        await fs.writeFile(path.join(root,"source.cjs"),source,{mode:0o600,flag:"wx"});
        return await new Promise((resolve,reject)=>{
            const child=spawn(process.execPath,["--check","source.cjs"],{cwd:root,env:{LANG:"C",HOME:root,TMPDIR:root},shell:false,stdio:["ignore","pipe","pipe"]});
            let output="",bytes=0,reason=null;
            const timer=setTimeout(()=>{reason="timeout";child.kill("SIGKILL");},5000);
            function collect(chunk){
                bytes+=chunk.length;
                if(bytes>16384){reason="output_limit";child.kill("SIGKILL");return;}
                output+=chunk.toString("utf8");
            }
            child.stdout.on("data",collect);child.stderr.on("data",collect);
            child.once("error",()=>{clearTimeout(timer);reject(Error("execution_unavailable"));});
            child.once("close",(code)=>{clearTimeout(timer);resolve({status:reason||(code===0?"passed":"failed"),exitCode:code,output:output.replaceAll(root,"<workspace>")});});
        });
    }finally{try{if(root)await fs.rm(root,{recursive:true,force:true});}finally{active--;}}
}
module.exports={checkSource};
