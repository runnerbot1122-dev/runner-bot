"use strict";
const {createHash}=require("node:crypto");
const {normalizeResult,compactDraftOutput}=require("./aiConsoleResult");
const hash=s=>createHash("sha256").update(s,"utf8").digest("hex");
function validateArgs(args){
    if(!Array.isArray(args)||args.length>8||args.some(a=>typeof a!=="string"||Buffer.byteLength(a)>100||a.includes("\0")||Buffer.from(a,"utf8").toString("utf8")!==a))throw Error("preview_invalid_args");
    return [...args];
}
function makePreview(entry,args){
    args=validateArgs(args);
    if(!entry||entry.originalHash!==null||typeof entry.source!=="string"||!entry.source.trim()||Buffer.byteLength(entry.source)>8192||hash(entry.source)!==entry.currentHash)throw Error("preview_invalid_source");
    // Only construct a request here; source is evaluated exclusively inside the existing isolated worker.
    const source=[
        'const __draftModule={exports:{}};',
        'await (async function(module,exports){',
        entry.source,
        '\n})(__draftModule,__draftModule.exports);',
        'const __cmd=__draftModule.exports;',
        'if(!__cmd||typeof __cmd.execute!=="function")throw Error("Comando sem execute");',
        'const __replies=[];',
        'const __reply=async value=>{if(typeof value!=="string"||Buffer.byteLength(value)>1000||__replies.length>=8)throw Error("Resposta fora dos limites da simulação");__replies.push(value);};',
        'await __cmd.execute(Object.freeze({args:Object.freeze('+JSON.stringify(args)+'),command:Array.isArray(__cmd.name)?__cmd.name[0]:__cmd.name,prefix:"7",isGroup:true,isOwner:false,isAdmin:false,reply:__reply,replyNYX:__reply,react:async()=>{}}));',
        'return JSON.stringify(__replies);'
    ].join("\n");
    if(Buffer.byteLength(source)>16384||source.includes("\0"))throw Error("preview_invalid_source");
    return {language:"javascript_async",source,hash:hash(source)};
}
async function previewDraft(entry,args,runDraft){
    if(typeof runDraft!=="function")throw Error("runner_unavailable");
    const request=makePreview(entry,args),raw=await runDraft(request);
    if(raw?.hash!==request.hash)throw Error("unconfirmed_result");
    const r=normalizeResult(raw);
    return {...r,output:compactDraftOutput(r,request.language)};
}
module.exports={makePreview,previewDraft,validateArgs};
