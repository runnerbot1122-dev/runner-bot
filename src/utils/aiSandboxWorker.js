"use strict";
// Transport adapter only: disabled until an explicitly provisioned SDK factory is supplied.
const fs=require("node:fs/promises");
const path=require("node:path");
const crypto=require("node:crypto");
const {normalizeResult}=require("./aiConsoleResult");
const FILES=Object.freeze(["scripts/ai-sandbox-draft.js","scripts/ai-console-runner.js","scripts/ai-test-runner.js","src/utils/aiConsoleResult.js","src/utils/aiCommandTest.js"]);
const ROOT="/tmp/ai-worker";
const COMMAND="AI_DEV_CONTAINER_RUNNER=1 node /tmp/ai-worker/scripts/ai-sandbox-draft.js";
function createSandboxWorker({createSandbox,root=path.resolve(__dirname,"../..")}={}){
    if(typeof createSandbox!=="function")throw Error("invalid_worker_configuration");
    let active=false,blocked=false;
    return async function runDraft(draft){
        if(blocked)throw Error("cleanup_unconfirmed");
        if(active)throw Error("busy");
        if(!draft||!["javascript","javascript_async","python","command_test"].includes(draft.language)||typeof draft.source!=="string"||!draft.source.trim()||Buffer.byteLength(draft.source)>16384||draft.source.includes("\0")||Buffer.from(draft.source,"utf8").toString("utf8")!==draft.source||crypto.createHash("sha256").update(draft.source).digest("hex")!==draft.hash)throw Error("invalid_draft");
        const request={language:draft.language,source:draft.source,hash:draft.hash};
        active=true;
        let box;
        try{
            // Read only reviewed runtime sources, not the repository or host environment.
            const sources=await Promise.all(FILES.map(f=>fs.readFile(path.join(root,f),"utf8")));
            box=await createSandbox({networkIsolation:"ISOLATED",idleTimeoutMinutes:5,resources:{cpu:2,memoryGB:1}});
            if(box.networkIsolation!=="ISOLATED")throw Error("runner_unavailable");
            for(let i=0;i<FILES.length;i++)await box.files.write(ROOT+"/"+FILES[i],sources[i],{mode:0o600});
            await box.files.write(ROOT+"/request.json",JSON.stringify(request),{mode:0o600});
            // Images must already exist in the prepared sandbox/checkpoint. Never execute raw draft as shell.
            const response=await box.exec(COMMAND,{ephemeral:true,timeoutSec:40,maxOutputBytes:32768});
            if(response.exitCode!==0||response.truncated||response.timedOut||typeof response.stdout!=="string"||Buffer.byteLength(response.stdout)>32768)throw Error("runner_unavailable");
            const parsed=JSON.parse(response.stdout);
            if(parsed.hash!==request.hash)throw Error("unconfirmed_result");
            return Object.freeze({...normalizeResult(parsed.result),hash:request.hash});
        }finally{
            try{if(box){try{await box.destroy();}catch{blocked=true;throw Error("cleanup_unconfirmed");}}}
            finally{active=false;}
        }
    };
}
module.exports={createSandboxWorker};
