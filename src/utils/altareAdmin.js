"use strict";
const {allowedOwnerChat:allowed}=require("./aiOwnerChatAccess");
const fs=require("node:fs/promises");
const path=require("node:path");
const os=require("node:os");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const exec=promisify(execFile);
const SHA=/^[a-f0-9]{40}$/;
const ROOT=path.resolve(__dirname,"../..");
function fail(code){return Object.assign(Error(code),{code});}
function assertOwner(ctx){if(!allowed(ctx)||ctx.isInternal||ctx.aiToolCall===true)throw fail("forbidden");}
async function installedCommit({root=ROOT,execute=exec}={}){
 const env={PATH:process.env.PATH||"/usr/bin:/bin",LANG:"C",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",GIT_TERMINAL_PROMPT:"0"};
 try{
  const {stdout}=await execute("git",["rev-parse","--verify","HEAD"],{cwd:root,env,timeout:5000,maxBuffer:4096});
  const sha=String(stdout).trim();
  return SHA.test(sha)?sha:null;
 }catch{return null;}
}
function createAdmin({revision=installedCommit,stats=()=>fs.statfs(ROOT),memory=()=>process.memoryUsage(),uptime=()=>process.uptime(),runtime=()=>({node:process.versions.node,platform:process.platform,arch:process.arch,host:process.env.RUNNER_HOST==="altare"?"altare":"outro"})}={}){
 return {
  async version(ctx){
   assertOwner(ctx);
   return {commit:await revision(),...runtime()};
  },
  async diagnostics(ctx){
   assertOwner(ctx);
   const v=await revision();
   const [disk,mem]=await Promise.all([stats().catch(()=>null),Promise.resolve().then(memory)]);
   return {commit:v,...runtime(),uptimeSeconds:Math.floor(uptime()),rssMiB:Math.round(mem.rss/1048576),diskFreeMiB:disk?Math.floor(Number(disk.bavail)*Number(disk.bsize)/1048576):null};
  }
 };
}
const admin=createAdmin();
const formatVersion=r=>["Versão instalada","Commit: "+(r.commit||"indisponível"),"Node.js: "+r.node,"Hospedagem: "+r.host,"Plataforma: "+r.platform+"/"+r.arch].join("\n");
const formatDiagnostics=r=>[formatVersion(r),"Tempo ativo: "+r.uptimeSeconds+" s","Memória do processo: "+r.rssMiB+" MiB","Disco livre: "+(r.diskFreeMiB===null?"indisponível":r.diskFreeMiB+" MiB"),"Diagnóstico local: nenhuma configuração ou sessão alterada."].join("\n");
module.exports={createAdmin,admin,installedCommit,formatVersion,formatDiagnostics};
