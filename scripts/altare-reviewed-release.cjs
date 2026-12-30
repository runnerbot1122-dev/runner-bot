"use strict";
// Reviewed release policy for the permanent supervisor. No WhatsApp input
// controls the repository, ref, command, path, or subprocess arguments.
const REPO="https://github.com/runnerbot1122-dev/runner-bot.git";
const PLAN_URL="https://raw.githubusercontent.com/runnerbot1122-dev/runner-bot/main/releases/altare-approved.json";
const SHA=/^[a-f0-9]{40}$/;
const MAX_PATHS=250;
function fail(code){return Object.assign(Error(code),{code});}
function safePath(p){
 if(typeof p!=="string"||p.length>240||!/^[-A-Za-z0-9_./]+$/.test(p)||p.split("/").some(s=>!s||s==="."||s===".."))return false;
 // Version 1 supports code-only releases. Mutable settings, sessions, credentials,
 // package manifests and database state are never checked out by this engine.
 if(p==="releases/altare-approved.json")return true;
 return /^(?:src\/(?:commands|utils|core)\/|tests\/|scripts\/|docs\/|\.github\/workflows\/|packages\/|figurinha-com-som\/)[-A-Za-z0-9_./]+$/.test(p)
   && !/(?:^|\/)(?:node_modules|sessions|database|storage|config|\.git)(?:\/|$)/i.test(p)
   && !/(?:^|\/)(?:package(?:-lock)?\.json|\.env(?:\..*)?|creds\.json)$/i.test(p)
   && /\.(?:js|cjs|mjs|json|md|yml|yaml)$/.test(p);
}
function validatePlan(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join(",")!=="from,revision,schema"||value.schema!==1||(typeof value.revision!=="string"||!SHA.test(value.revision))||!value.from||typeof value.from!=="object"||Array.isArray(value.from))throw fail("RELEASE_PLAN_INVALID");
 const entries=Object.entries(value.from);
 if(!entries.length||entries.length>30)throw fail("RELEASE_PLAN_INVALID");
 const from=Object.create(null);
 for(const [sha,paths] of entries){
  if(!SHA.test(sha)||sha===value.revision||!Array.isArray(paths)||!paths.length||paths.length>MAX_PATHS||paths.some(p=>!safePath(p))||new Set(paths).size!==paths.length)throw fail("RELEASE_SCOPE_INVALID");
  from[sha]=Object.freeze([...paths].sort());
 }
 return Object.freeze({schema:1,revision:value.revision,from:Object.freeze(from)});
}
async function readApprovedPlan({request=fetch}={}){
 const response=await request(PLAN_URL,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{Accept:"application/json","User-Agent":"Altare-Release-Manager/1.0"}});
 if(!response.ok||!response.body)throw fail("RELEASE_PLAN_UNAVAILABLE");
 const reader=response.body.getReader(),chunks=[];
 let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)throw fail("RELEASE_PLAN_TOO_LARGE");chunks.push(Buffer.from(value));}
 }finally{await reader.cancel().catch(()=>{});}
 let parsed;try{parsed=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{throw fail("RELEASE_PLAN_INVALID");}
 return validatePlan(parsed);
}
function exactDiff(raw,expected){
 const fields=String(raw).split("\0");if(fields.at(-1)==="")fields.pop();
 if(fields.length!==expected.length*2)throw fail("RELEASE_DIFF_MISMATCH");
 const paths=[];
 for(let i=0;i<fields.length;i+=2){if(!["A","M"].includes(fields[i])||!safePath(fields[i+1]))throw fail("RELEASE_DIFF_MISMATCH");paths.push(fields[i+1]);}
 if(JSON.stringify(paths.sort())!==JSON.stringify(expected))throw fail("RELEASE_DIFF_MISMATCH");
}
function assertRegularTree(raw,expected){
 const entries=String(raw).split("\0").filter(Boolean);
 const paths=entries.map(line=>{
  const m=/^(100644|100755) blob [a-f0-9]{40}\t(.+)$/.exec(line);
  if(!m||!safePath(m[2]))throw fail("RELEASE_TREE_INVALID");
  return m[2];
 });
 if(JSON.stringify(paths.sort())!==JSON.stringify(expected))throw fail("RELEASE_TREE_INVALID");
}
// Parent supervisor must stop the app and provide the existing lock/auth checks.
// Checkout and rollback never use --force, reset --hard, clean, or npm install.
function applyReviewedRelease({plan,git,ensureStopped,validate}){
 const approved=validatePlan(plan);
 if(typeof git!=="function"||typeof ensureStopped!=="function"||typeof validate!=="function")throw fail("RELEASE_SUPERVISOR_REQUIRED");
 ensureStopped();
 const before=git(["rev-parse","HEAD"]);
 if(!SHA.test(before))throw fail("RELEASE_INSTALLED_UNKNOWN");
 if(before===approved.revision)return {status:"current",revision:before};
 const paths=approved.from[before];
 if(!paths)throw fail("RELEASE_BASE_NOT_APPROVED");
 const statusArgs=["status","--porcelain","--untracked-files=all","--",...paths,"package.json","package-lock.json"];
 if(git(statusArgs))throw fail("RELEASE_LOCAL_CHANGES");
 git(["-c","core.hooksPath=/dev/null","fetch","--depth=1",REPO,approved.revision]);
 if(git(["rev-parse","FETCH_HEAD"])!==approved.revision)throw fail("RELEASE_FETCH_MISMATCH");
 exactDiff(git(["diff","--name-status","--no-renames","-z",before,approved.revision,"--"]),paths);
 assertRegularTree(git(["ls-tree","-z",approved.revision,"--",...paths]),paths);
 ensureStopped();
 if(git(statusArgs))throw fail("RELEASE_LOCAL_CHANGES");
 try{
  git(["-c","core.hooksPath=/dev/null","checkout","--no-overwrite-ignore","--detach",approved.revision]);
  if(git(["rev-parse","HEAD"])!==approved.revision)throw fail("RELEASE_HEAD_MISMATCH");
  validate({revision:approved.revision,paths});
  return {status:"updated",revision:approved.revision,previous:before};
 }catch{
  ensureStopped();
  if(git(["rev-parse","HEAD"])!==before)git(["-c","core.hooksPath=/dev/null","checkout","--no-overwrite-ignore","--detach",before]);
  if(git(["rev-parse","HEAD"])!==before||git(statusArgs))throw fail("RELEASE_ROLLBACK_FAILED");
  validate({revision:before,paths:[]});
  throw fail("RELEASE_VALIDATION_ROLLED_BACK");
 }
}
module.exports={PLAN_URL,REPO,safePath,validatePlan,readApprovedPlan,exactDiff,assertRegularTree,applyReviewedRelease};
