"use strict";
// Trusted development checkout only; no arbitrary command execution or repository mutation.
const path=require("node:path");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {eligible}=require("./ai-project-workspace");
const exec=promisify(execFile);
const SHA=/^[a-f0-9]{40}$/;
const REF=/^refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]{0,120}$/;
function createGitOperations({repository}={}){
    if(typeof repository!=="string"||!path.isAbsolute(repository))throw Error("invalid_repository");
    const env={PATH:process.env.PATH||"/usr/bin:/bin",LANG:"C",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",GIT_NO_REPLACE_OBJECTS:"1",GIT_TERMINAL_PROMPT:"0",GIT_OPTIONAL_LOCKS:"0"};
    async function git(args){
        try{return (await exec("git",["--no-pager","--no-optional-locks","-C",repository,...args],{env,encoding:"utf8",timeout:10000,maxBuffer:1024*1024})).stdout;}
        catch{throw Error("git_operation_failed");}
    }
    async function commit(value){
        if(typeof value!=="string"||!SHA.test(value))throw Error("invalid_commit");
        if((await git(["rev-parse","--verify",value+"^{commit}"])).trim()!==value)throw Error("invalid_commit");
        return value;
    }
    return Object.freeze({
        async head(){
            return {commit:await commit((await git(["rev-parse","--verify","HEAD^{commit}"])).trim())};
        },
        async branches(){
            const raw=await git(["for-each-ref","--count=100","--sort=refname","--format=%(refname)%09%(objectname)","refs/heads/"]);
            const branches=[];
            for(const line of raw.split("\n").filter(Boolean)){
                const [ref,sha]=line.split("\t");
                if(REF.test(ref)&&SHA.test(sha))branches.push({name:ref.slice(11),commit:sha});
            }
            return {branches,possiblyTruncated:raw.split("\n").filter(Boolean).length===100};
        },
        async history(base,limit=10){
            await commit(base);
            if(!Number.isInteger(limit)||limit<1||limit>30)throw Error("invalid_limit");
            const raw=await git(["log","--no-show-signature","--format=%H","-n",String(limit),base,"--"]);
            const commits=raw.trim().split("\n").filter(Boolean);
            if(commits.some(s=>!SHA.test(s)))throw Error("invalid_git_result");
            return {base,commits};
        },
        async compare(base,target){
            await commit(base);await commit(target);
            const raw=await git(["diff","--no-ext-diff","--no-textconv","--no-renames","--name-status","-z",base,target,"--"]);
            const parts=raw.split("\0");if(parts.pop()!==""||parts.length%2)throw Error("invalid_git_result");
            const changes=[];let omitted=0;
            for(let i=0;i<parts.length;i+=2){
                const [status,name]=[parts[i],parts[i+1]];
                if(!/^[AMDT]$/.test(status)||!eligible(name)||changes.length>=200){omitted++;continue;}
                changes.push({status,name});
            }
            return {base,target,changes,omitted,readOnly:true};
        }
    });
}
module.exports={createGitOperations};
