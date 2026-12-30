"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {safePath,validatePlan,applyReviewedRelease}=require("./altare-reviewed-release.cjs");
const SHA=/^[a-f0-9]{40}$/;
function fail(code){return Object.assign(Error(code),{code});}
const isSha=s=>typeof s==="string"&&SHA.test(s);
function validateState(s){
 if(!s||typeof s!=="object"||Object.keys(s).sort().join(",")!=="active,pending,previous,schema"||s.schema!==1||!isSha(s.active)||!(s.previous===null||isSha(s.previous)&&s.previous!==s.active))throw fail("RELEASE_STATE_INVALID");
 if(s.pending!==null){
  const p=s.pending;
  if(!p||Object.keys(p).sort().join(",")!=="from,to"||p.from!==s.active||!isSha(p.to)||p.to===p.from)throw fail("RELEASE_STATE_INVALID");
 }
 return {schema:1,active:s.active,previous:s.previous,pending:s.pending&&{from:s.pending.from,to:s.pending.to}};
}
function createStateStore(root){
 if(!path.isAbsolute(root))throw fail("RELEASE_STATE_ROOT");
 const file=path.join(root,".altare-permanent-state.json");
 function read(){
  let fd;
  try{fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);}
  catch(e){if(e.code==="ENOENT")return null;throw fail("RELEASE_STATE_INVALID");}
  try{
   const st=fs.fstatSync(fd);
   if(!st.isFile()||st.size>2048||(st.mode&0o077)!==0)throw fail("RELEASE_STATE_INVALID");
   return validateState(JSON.parse(fs.readFileSync(fd,"utf8")));
  }catch{throw fail("RELEASE_STATE_INVALID");}finally{fs.closeSync(fd);}
 }
 function write(value){
  const s=validateState(value),tmp=file+"."+randomUUID()+".tmp";
  let fd;
  try{
   fd=fs.openSync(tmp,"wx",0o600);
   fs.writeFileSync(fd,JSON.stringify(s)+"\n");
   fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
   fs.renameSync(tmp,file);
   const d=fs.openSync(root,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY);
   try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
  }finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(tmp);}catch(e){if(e.code!=="ENOENT")throw e;}}
  return s;
 }
 return {read,write};
}
function changedPaths(raw){
 const f=String(raw).split("\0");if(f.at(-1)==="")f.pop();
 if(f.length%2||f.length>500)throw fail("RELEASE_DIFF_MISMATCH");
 const seen=new Set();
 for(let i=0;i<f.length;i+=2){
  const op=f[i],p=f[i+1];
  if(!["A","M","D"].includes(op)||!safePath(p)||seen.has(p))throw fail("RELEASE_DIFF_MISMATCH");
  seen.add(p);
 }
 return [...seen].sort();
}
function verifyTree(git,target,paths){
 if(!paths.length)return;
 const found=new Set();
 for(const line of String(git(["ls-tree","-z",target,"--",...paths])).split("\0").filter(Boolean)){
  const m=/^(100644|100755) blob [a-f0-9]{40}\t(.+)$/.exec(line);
  if(!m||!paths.includes(m[2])||found.has(m[2]))throw fail("RELEASE_TREE_INVALID");
  found.add(m[2]);
 }
 // The tree may omit files that are being removed by rollback. Exact diff
 // above determines those paths; never accept a symlink or gitlink.
}
function createDurableRelease({store,git,ensureStopped,validate,checkWorkingTree=()=>{},log=()=>{}}){
 if(!store||[git,ensureStopped,validate,checkWorkingTree,log].some(f=>typeof f!=="function"))throw fail("RELEASE_ADAPTER_REQUIRED");
 const head=()=>{const s=git(["rev-parse","HEAD"]);if(!isSha(s))throw fail("RELEASE_INSTALLED_UNKNOWN");return s;};
 const state=()=>{const s=store.read();if(!s)throw fail("RELEASE_STATE_MISSING");return validateState(s);};
 function check(paths=[]){ensureStopped();checkWorkingTree();if(git(["status","--porcelain","--untracked-files=all","--",...paths,"package.json","package-lock.json"]))throw fail("RELEASE_LOCAL_CHANGES");}
 function restoreCode(target,from){
  if(head()!==from||!isSha(target))throw fail("RELEASE_HEAD_MISMATCH");
  const paths=changedPaths(git(["diff","--name-status","--no-renames","-z",from,target,"--"]));
  if(!paths.length)throw fail("RELEASE_DIFF_MISMATCH");
  verifyTree(git,target,paths);check(paths);
  git(["-c","core.hooksPath=/dev/null","checkout","--no-overwrite-ignore","--detach",target]);
  if(head()!==target)throw fail("RELEASE_HEAD_MISMATCH");
  validate({revision:target,paths:paths.filter(p=>String(git(["ls-tree","-z",target,"--",p])).length>0)});
 }
 function initialize(baseline){
  if(!isSha(baseline))throw fail("RELEASE_BASE_INVALID");
  let s=store.read();
  if(!s){if(head()!==baseline)throw fail("RELEASE_BASE_NOT_APPROVED");check();validate({revision:baseline,paths:[]});s=store.write({schema:1,active:baseline,previous:null,pending:null});}
  s=validateState(s);
  if(s.pending){
   const current=head();
   if(current!==s.active){
    if(current!==s.pending.to)throw fail("SUPERVISOR_RECOVERY_UNKNOWN_HEAD");
    restoreCode(s.active,current);
   }else{check();validate({revision:current,paths:[]});}
   s=store.write({...s,pending:null});log("INTERRUPTED_RELEASE_RECOVERED");
  }
  if(head()!==s.active)throw fail("RELEASE_HEAD_MISMATCH");
  return s.active;
 }
 function begin(target){
  const s=state();
  if(s.pending||head()!==s.active||!isSha(target)||target===s.active)throw fail("RELEASE_STATE_MISMATCH");
  check();
  store.write({...s,pending:{from:s.active,to:target}});
  return s;
 }
 function apply(plan){
  const p=validatePlan(plan),s=state();
  if(!Object.hasOwn(p.from,s.active))throw fail("RELEASE_BASE_NOT_APPROVED");
  begin(p.revision);
  return applyReviewedRelease({plan:p,git,ensureStopped,validate});
 }
 function restore(target,from){
  let s=state();
  if(head()!==from)throw fail("RELEASE_HEAD_MISMATCH");
  if(s.pending){
   if(target!==s.active||from!==s.pending.to)throw fail("RELEASE_ROLLBACK_NOT_APPROVED");
   restoreCode(target,from);
   store.write({...s,pending:null});
   return;
  }
  if(s.active!==from||s.previous!==target)throw fail("RELEASE_ROLLBACK_NOT_APPROVED");
  s=begin(target);
  restoreCode(target,from);
 }
 function readPrevious(){const s=state();return s.previous?{current:s.active,previous:s.previous}:null;}
 function writePrevious(pair){
  const s=state();
  if(!s.pending||pair.current!==s.pending.to||pair.previous!==s.active||head()!==pair.current)throw fail("RELEASE_STATE_MISMATCH");
  store.write({schema:1,active:pair.current,previous:pair.previous,pending:null});
 }
 // A failed apply can leave HEAD unchanged or have already rolled back.
 // Clear the pending transaction only after the old process is verified ready.
 function settleRecovered(revision){
  const s=state();
  if(s.pending&&s.active===revision&&head()===revision)store.write({...s,pending:null});
 }
 return {initialize,apply,restore,readPrevious,writePrevious,settleRecovered,readRevision:head};
}
module.exports={createStateStore,createDurableRelease,validateState,changedPaths};
