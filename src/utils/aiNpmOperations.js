"use strict";
const crypto=require("node:crypto");
const {analyzeManifest}=require("./aiDependencyManager");
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
const sections=["dependencies","devDependencies","optionalDependencies","peerDependencies"];
function plain(v){return v!==null&&typeof v==="object"&&Object.getPrototypeOf(v)===Object.prototype;}
function parseLock(source){
    if(typeof source!=="string"||Buffer.byteLength(source)>2*1024*1024)throw Error("invalid_lockfile");
    const lock=JSON.parse(source);
    if(!plain(lock)||lock.lockfileVersion!==3||!plain(lock.packages)||!Object.hasOwn(lock.packages,"")||!plain(lock.packages[""]))throw Error("invalid_lockfile");
    const entries=Object.entries(lock.packages);
    if(entries.length>10000||entries.some(([name,e])=>name.length>1024||!plain(e)))throw Error("invalid_lockfile");
    return lock;
}
function strongIntegrity(value){
    if(typeof value!=="string"||value.length>128)return false;
    const m=/^sha(256|384|512)-([A-Za-z0-9+/=]+)$/.exec(value);
    if(!m)return false;
    const bytes=Buffer.from(m[2],"base64");
    return bytes.length===Number(m[1])/8&&bytes.toString("base64")===m[2];
}
function inspectNpmProject(manifestSource,lockSource){
    const manifest=analyzeManifest(manifestSource);
    const lock=parseLock(lockSource),root=lock.packages[""];
    const mismatch=[];
    for(const section of sections){
        const expected=new Map(manifest.dependencies.filter(d=>d.section===section).map(d=>[d.name,d.spec]));
        const actual=root[section]??{};
        if(!plain(actual))throw Error("invalid_lockfile");
        for(const [name,spec] of expected)if(!Object.hasOwn(actual,name)||actual[name]!==spec)mismatch.push({section,name,reason:"manifest_mismatch"});
        for(const name of Object.keys(actual))if(!expected.has(name))mismatch.push({section,name,reason:"lock_only"});
    }
    const safeVersion=v=>typeof v==="string"&&v.length<=80&&/^[0-9A-Za-z.+-]+$/.test(v)?v:null;
    const direct=manifest.dependencies.map(d=>{
        const entry=Object.hasOwn(lock.packages,"node_modules/"+d.name)?lock.packages["node_modules/"+d.name]:null;
        return {name:d.name,section:d.section,kind:d.kind,lockedVersion:safeVersion(entry?.version),presentInLock:!!entry,hasInstallScript:entry?.hasInstallScript===true};
    });
    let external=0,withoutIntegrity=0,installScripts=0,nodeRequirements=0,links=0;
    for(const [name,e] of Object.entries(lock.packages)){
        if(!name)continue;
        if(e.link===true)links++;
        let npmRegistry=false;
        if(typeof e.resolved==="string"){
            try{const u=new URL(e.resolved);npmRegistry=u.protocol==="https:"&&u.hostname==="registry.npmjs.org"&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash;}catch{}
        }
        if(!npmRegistry)external++;
        if(!strongIntegrity(e.integrity))withoutIntegrity++;
        if(e.hasInstallScript===true)installScripts++;
        if(typeof e.engines?.node==="string")nodeRequirements++;
    }
    return {manifestHash:manifest.manifestHash,lockHash:hash(lockSource),lockfileVersion:3,rootMatches:mismatch.length===0,mismatch,direct,summary:{packages:Object.keys(lock.packages).length-1,externalOrUnknown:external,withoutStrongIntegrity:withoutIntegrity,installScripts,nodeRequirements,links},requiresReview:true,installed:false};
}
async function inspectNpmSnapshot(snapshot){
    if(!snapshot||typeof snapshot.commit!=="string"||! /^[a-f0-9]{40}$/.test(snapshot.commit)||typeof snapshot.read!=="function"||typeof snapshot.list!=="function")throw Error("invalid_snapshot");
    const entries=new Map(snapshot.list().map(e=>[e.name,e]));
    const files=[];
    for(const name of ["package.json","package-lock.json"]){
        const e=entries.get(name);
        if(!e)throw Error("missing_project_file");
        const source=await snapshot.read(name);
        if(typeof source!=="string"||Buffer.byteLength(source)!==e.bytes||hash(source)!==e.sha256)throw Error("snapshot_conflict");
        files.push(source);
    }
    return {...inspectNpmProject(...files),commit:snapshot.commit};
}
module.exports={inspectNpmProject,inspectNpmSnapshot};
