"use strict";
const crypto=require("node:crypto");
const NAME=/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const VERSION=/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const SECTIONS=["dependencies","devDependencies","optionalDependencies","peerDependencies"];
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
function plain(v){return v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;}
function validName(n){return typeof n==="string"&&n.length<=100&&NAME.test(n)&&!["constructor","prototype","__proto__"].includes(n);}
function parse(source){
    if(typeof source!=="string"||Buffer.byteLength(source)>65536)throw Error("invalid_manifest");
    const d=JSON.parse(source);
    if(!plain(d))throw Error("invalid_manifest");
    let count=0;
    for(const section of SECTIONS){
        if(!Object.hasOwn(d,section))continue;
        if(!plain(d[section]))throw Error("invalid_manifest");
        for(const [name,spec] of Object.entries(d[section])){
            if(++count>512||!validName(name)||typeof spec!=="string"||!spec.trim()||spec.length>512||/[\u0000-\u001f\u007f]/.test(spec))throw Error("invalid_dependency");
        }
    }
    return d;
}
function classify(spec){
    if(VERSION.test(spec))return "exact";
    if(/^[~^](?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(spec))return "simple_range";
    if(/^(?:git(?:\+[^:]+)?:|github:|gitlab:|bitbucket:|https?:|file:|link:|workspace:|npm:)/i.test(spec)||/^[\w.-]+\/[\w.-]+(?:#.*)?$/.test(spec))return "external_or_alias";
    return "other";
}
function analyzeManifest(source){
    const d=parse(source),dependencies=[];
    for(const section of SECTIONS)for(const [name,spec] of Object.entries(d[section]||{}))dependencies.push({name,spec,section,kind:classify(spec)});
    return {manifestHash:hash(source),moduleType:d.type==="module"?"module":"commonjs",dependencies};
}
function proposeDependency(source,{name,version,section="dependencies",expectedHash}={}){
    const d=parse(source);
    if(expectedHash!==hash(source))throw Error("manifest_conflict");
    if(!validName(name)||typeof version!=="string"||version.length>40||!VERSION.test(version)||!["dependencies","devDependencies"].includes(section))throw Error("invalid_proposal");
    const existing=SECTIONS.filter(key=>Object.hasOwn(d[key]||{},name));
    if(existing.some(key=>key!==section))throw Error("section_conflict");
    const previous=d[section]?.[name]??null;
    if(previous!==null&&!["exact","simple_range"].includes(classify(previous)))throw Error("manual_review_required");
    if(previous===version)throw Error("no_change");
    // Manifest proposal only: never run npm, fetch packages or modify the original.
    const next={...d,[section]:{...d[section],[name]:version}};
    const proposedSource=JSON.stringify(next,null,2)+"\n";
    if(Buffer.byteLength(proposedSource)>65536)throw Error("invalid_manifest");
    parse(proposedSource);
    return {name,section,previous,version,originalHash:expectedHash,proposedHash:hash(proposedSource),proposedSource,requiresReview:true,lockfileUpdated:false};
}
module.exports={analyzeManifest,proposeDependency};
