"use strict";
// Runs only in a disposable sandbox with the reviewed Docker runner.
const fs=require("node:fs");
const {runConsoleDraft}=require("./ai-console-runner");
const {normalizeResult,normalizeFailure}=require("../src/utils/aiConsoleResult");
async function main(){
    const bytes=fs.readFileSync("/tmp/ai-worker/request.json");
    if(bytes.length>65536)throw Error("invalid_draft");
    const draft=JSON.parse(bytes.toString("utf8"));
    let result;
    try{result=normalizeResult(await runConsoleDraft(draft));}
    catch(e){result=normalizeFailure(e);}
    process.stdout.write(JSON.stringify({hash:draft.hash,result}));
}
if(require.main===module)main().catch(()=>{process.exitCode=1;});
