"use strict";
// Development/CI host only. Never expose the Docker daemon to the WhatsApp process.
const {spawn,execFile}=require("node:child_process");
const crypto=require("node:crypto");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {promisify}=require("node:util");
const exec=promisify(execFile);
const IMAGE="node:20-bookworm-slim",PYTHON_IMAGE="python:3.12-slim-bookworm";
const MAX_SOURCE=65536,MAX_OUTPUT=32768;
let active=false;
const WORKER=[
    'const fs=require("node:fs");',
    'const {spawnSync}=require("node:child_process");',
    'const input=JSON.parse(fs.readFileSync(0,"utf8"));',
    'fs.writeFileSync("/tmp/source.cjs",input.source,{flag:"wx",mode:0o600});',
    'fs.writeFileSync("/tmp/draft.test.cjs",input.testSource,{flag:"wx",mode:0o600});',
    'const r=spawnSync(process.execPath,["--test","/tmp/draft.test.cjs"],{stdio:"inherit",cwd:"/tmp",env:{PATH:"/usr/local/bin:/usr/bin:/bin",HOME:"/tmp",NODE_ENV:"test"}});',
    'process.exitCode=Number.isInteger(r.status)?r.status:1;'
].join("\n");
const PROJECT_WORKER=[
    'const fs=require("node:fs");',
    'const path=require("node:path");',
    'const {spawnSync}=require("node:child_process");',
    'const input=JSON.parse(fs.readFileSync(0,"utf8"));',
    'const root="/tmp/project";fs.mkdirSync(root);',
    'for(const f of input.files){const dest=path.join(root,f.name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,f.source,{flag:"wx",mode:0o600});}',
    'const r=spawnSync(process.execPath,["--test",...input.tests],{cwd:root,stdio:"inherit",env:{PATH:"/usr/local/bin:/usr/bin:/bin",HOME:"/tmp",TMPDIR:"/tmp",NODE_ENV:"test"}});',
    'process.exitCode=Number.isInteger(r.status)?r.status:1;'
].join("\n");
const PROJECT_FILES=Object.freeze(["package.json","src/utils/aiWorkspace.js","src/utils/aiExecutionEngine.js","tests/ai-workspace.test.js","tests/ai-execution-engine.test.js"]);
const PROJECT_TESTS=Object.freeze(["tests/ai-workspace.test.js","tests/ai-execution-engine.test.js"]);
async function runProjectTests(files){
    if(!Array.isArray(files)||files.length!==PROJECT_FILES.length)throw Error("invalid_project");
    const seen=new Set();
    for(const f of files){
        if(!f||!PROJECT_FILES.includes(f.name)||seen.has(f.name)||typeof f.source!=="string"||Buffer.byteLength(f.source)>MAX_SOURCE)throw Error("invalid_project");
        seen.add(f.name);
    }
    return runContainer("project",JSON.stringify({files,tests:PROJECT_TESTS}));
}
function validate(source,testSource){
    for(const s of [source,testSource])if(typeof s!=="string"||!s.trim()||Buffer.byteLength(s)>MAX_SOURCE)throw Error("invalid_source");
}
async function runDraftTests(source,testSource){
    validate(source,testSource);
    return runContainer("javascript",JSON.stringify({source,testSource}));
}
async function runPythonDraft(source){
    if(typeof source!=="string"||!source.trim()||Buffer.byteLength(source)>16384||source.includes("\0")||Buffer.from(source,"utf8").toString("utf8")!==source)throw Error("invalid_source");
    return runContainer("python",source);
}
async function runContainer(language,input){
    const python=language==="python",project=language==="project";
    const imageName=python?PYTHON_IMAGE:IMAGE;
    if(process.platform!=="linux"||process.env.AI_DEV_CONTAINER_RUNNER!=="1")throw Error("runner_disabled");
    if(active)throw Error("busy");
    active=true;
    let config;
    const name="ai-draft-"+crypto.randomBytes(16).toString("hex");
    try{
        config=await fs.mkdtemp(path.join(os.tmpdir(),"ai-docker-config-"));
        const base=["--config",config,"--host","unix:///var/run/docker.sock"];
        const env={PATH:process.env.PATH||"/usr/bin:/bin",HOME:config,LANG:"C"};
        // Resolve the locally provisioned image once, so tag changes cannot change this run.
        const image=await exec("docker",[...base,"image","inspect","--format","{{.Id}}",imageName],{env,timeout:5000,maxBuffer:4096});
        const id=image.stdout.trim();
        if(!/^sha256:[a-f0-9]{64}$/.test(id))throw Error("image_unavailable");
        try{
            return await new Promise((resolve,reject)=>{
                const args=[...base,"run","--pull=never","--name",name,"--init","--network","none","--ipc","none","--read-only","--cap-drop","ALL","--security-opt","no-new-privileges=true","--pids-limit","64","--memory","128m","--memory-swap","128m","--cpus","1","--user","65534:65534","--tmpfs","/tmp:rw,nosuid,nodev,noexec,size=16m,mode=1777","--ulimit","core=0","--log-driver","local","--log-opt","max-size=1m","--log-opt","max-file=1","--log-opt","compress=false","--workdir","/tmp","-i",...(python?["--entrypoint","python3",id,"-I","-B","-u","-"]:["--entrypoint","node",id,"-e",project?PROJECT_WORKER:WORKER])];
                const child=spawn("docker",args,{env,shell:false,stdio:["pipe","pipe","pipe"]});
                let bytes=0,reason=null;const chunks=[];
                const stop=r=>{if(!reason){reason=r;child.kill("SIGKILL");}};
                const timer=setTimeout(()=>stop("timeout"),project?30000:15000);
                const collect=c=>{
                    if(reason)return;
                    bytes+=c.length;
                    if(bytes>MAX_OUTPUT){stop("output_limit");return;}
                    chunks.push(c);
                };
                child.stdout.on("data",collect);child.stderr.on("data",collect);
                child.stdin.on("error",()=>{});
                child.once("error",()=>{clearTimeout(timer);reject(Error("runner_unavailable"));});
                child.once("close",code=>{
                    clearTimeout(timer);
                    resolve({status:reason||(code===0?"passed":code===1?"failed":"runner_error"),exitCode:code,output:Buffer.concat(chunks).toString("utf8"),imageId:id});
                });
                child.stdin.end(input);
            });
        }finally{
            try{await exec("docker",[...base,"rm","-f",name],{env,timeout:10000,maxBuffer:8192});}
            catch(e){if(!/No such container/i.test(String(e.stderr||"")))throw Error("cleanup_unconfirmed");}
        }
    }finally{
        try{if(config)await fs.rm(config,{recursive:true,force:true});}finally{active=false;}
    }
}
module.exports={runDraftTests,runPythonDraft,runProjectTests,PROJECT_FILES,PROJECT_TESTS};
