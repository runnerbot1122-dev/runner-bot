"use strict";
const crypto=require("node:crypto");
const MAX_BYTES=65536,MAX_LINES=1000,MAX_CELLS=1000000;
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
function lines(source){
    if(typeof source!=="string"||Buffer.byteLength(source)>MAX_BYTES||Buffer.from(source,"utf8").toString("utf8")!==source)throw Error("invalid_source");
    // Retain exact line endings, including the absence of a final newline.
    const result=source.match(/[^\n]*\n|[^\n]+$/g)||[];
    if(result.length>MAX_LINES)throw Error("diff_limit");
    return result;
}
function createPatch(before,after){
    const a=lines(before),b=lines(after),w=b.length+1;
    if((a.length+1)*w>MAX_CELLS)throw Error("diff_limit");
    const dp=new Uint16Array((a.length+1)*w);
    for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--){
        dp[i*w+j]=a[i]===b[j]?1+dp[(i+1)*w+j+1]:Math.max(dp[(i+1)*w+j],dp[i*w+j+1]);
    }
    const operations=[];
    let i=0,j=0,added=0,removed=0;
    while(i<a.length||j<b.length){
        if(i<a.length&&j<b.length&&a[i]===b[j]){operations.push({kind:"keep",line:a[i++]});j++;}
        else if(i<a.length&&(j===b.length||dp[(i+1)*w+j]>=dp[i*w+j+1])){operations.push({kind:"remove",line:a[i++]});removed++;}
        else{operations.push({kind:"add",line:b[j++]});added++;}
    }
    return {version:1,baseHash:hash(before),resultHash:hash(after),added,removed,operations};
}
function applyPatch(before,patch){
    const a=lines(before);
    if(!patch||patch.version!==1||patch.baseHash!==hash(before))throw Error("patch_conflict");
    if(!Array.isArray(patch.operations)||patch.operations.length>2*MAX_LINES||typeof patch.resultHash!=="string"||!/^[a-f0-9]{64}$/.test(patch.resultHash))throw Error("invalid_patch");
    let i=0,added=0,removed=0,bytes=0;const out=[];
    for(const op of patch.operations){
        if(!op||!["keep","add","remove"].includes(op.kind)||typeof op.line!=="string"||lines(op.line).length!==1)throw Error("invalid_patch");
        if(op.kind!=="add"&&a[i++]!==op.line)throw Error("patch_conflict");
        if(op.kind==="remove"){removed++;continue;}
        if(op.kind==="add")added++;
        bytes+=Buffer.byteLength(op.line);
        if(bytes>MAX_BYTES||out.length>=MAX_LINES)throw Error("diff_limit");
        out.push(op.line);
    }
    const result=out.join("");
    if(i!==a.length||added!==patch.added||removed!==patch.removed||hash(result)!==patch.resultHash)throw Error("invalid_patch");
    lines(result);
    return result;
}
function preview(patch){
    // Plain display only; escapes control characters to prevent misleading terminal output.
    const escape=s=>s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,c=>JSON.stringify(c).slice(1,-1));
    if(!patch||!Array.isArray(patch.operations)||patch.operations.length>2*MAX_LINES)throw Error("invalid_patch");
    const changed=patch.operations.filter(o=>o.kind!=="keep");
    const shown=changed.slice(0,80).map(o=>(o.kind==="add"?"+ ":"- ")+escape(o.line).slice(0,180));
    return {added:patch.added,removed:patch.removed,text:shown.join("\n").slice(0,6000),truncated:changed.length>80||shown.join("\n").length>6000||changed.some(o=>escape(o.line).length>180)};
}
module.exports={createPatch,applyPatch,preview};
