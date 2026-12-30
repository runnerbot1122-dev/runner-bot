"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validatePlan,readApprovedPlan,PLAN_URL,REPO,applyReviewedRelease,safePath}=require("../scripts/altare-reviewed-release.cjs");
const before="a".repeat(40),next="b".repeat(40),file="src/utils/example.js";
const plan={schema:1,revision:next,from:{[before]:[file]}};
test("release policy rejects state, dependency, traversal and arbitrary executable paths",()=>{
 for(const p of ["package.json","package-lock.json","src/config/config.js","src/sessions/local/creds.json","src/database/storage/x.json","src/utils/../config/a.js","scripts/node_modules/a.js","src/utils/.env","src/utils/x.sh","index.js"]){
  assert.equal(safePath(p),false,p);assert.throws(()=>validatePlan({...plan,from:{[before]:[p]}}),/RELEASE_SCOPE_INVALID/);
 }
 assert.equal(safePath(file),true);
 assert.throws(()=>validatePlan({...plan,revision:"main"}),/RELEASE_PLAN_INVALID/);
 assert.throws(()=>validatePlan({...plan,from:{[before]:[file,file]}}),/RELEASE_SCOPE_INVALID/);
});
test("approved release reader only contacts fixed HTTPS endpoint and rejects malformed plans",async()=>{
 const result=await readApprovedPlan({request:async(url,opts)=>{
  assert.equal(url,PLAN_URL);assert.equal(opts.redirect,"error");assert.equal(opts.method,"GET");
  assert.equal(opts.headers.Authorization,undefined);
  return new Response(JSON.stringify(plan));
 }});
 assert.deepEqual(result.from[before],[file]);
 await assert.rejects(readApprovedPlan({request:async()=>new Response("{}",{status:404})}),/RELEASE_PLAN_UNAVAILABLE/);
 await assert.rejects(readApprovedPlan({request:async()=>new Response("x".repeat(65537))}),/RELEASE_PLAN_TOO_LARGE/);
});
function fixture({dirty="",diff="M\0"+file+"\0",tree="100644 blob "+"c".repeat(40)+"\t"+file+"\0",fetchHead=next,rejectValidation=false,head=before}={}){
 const calls=[],checks=[];let current=head,stopped=0;
 const git=args=>{
  calls.push(args);
  if(args[0]==="rev-parse")return args[1]==="HEAD"?current:fetchHead;
  if(args[0]==="status")return dirty;
  if(args[0]==="diff")return diff;
  if(args[0]==="ls-tree")return tree;
  if(args.includes("fetch")){assert.ok(args.includes(REPO));return "";}
  if(args.includes("checkout")){assert.ok(!args.includes("--force"));current=args.at(-1);return "";}
  throw Error("unexpected command");
 };
 const options={plan,git,ensureStopped(){stopped++;},validate(info){checks.push(info);if(rejectValidation&&info.revision===next)throw Error("fixture");}};
 return {options,calls,checks,get current(){return current;},get stopped(){return stopped;}};
}
test("reviewed release checkout validates exact scope, then records prior revision",()=>{
 const f=fixture();assert.deepEqual(applyReviewedRelease(f.options),{status:"updated",revision:next,previous:before});
 assert.equal(f.current,next);assert.ok(f.stopped>=2);assert.equal(f.checks.length,1);
 assert.ok(f.calls.every(a=>!a.includes("clean")&&!a.includes("reset")));
});
test("unapproved bases, dirty files, wrong commit, deletions and symlink trees fail before checkout",()=>{
 for(const [options,pattern] of [[{head:"d".repeat(40)},/BASE_NOT_APPROVED/],[{dirty:" M "+file},/LOCAL_CHANGES/],[{fetchHead:before},/FETCH_MISMATCH/],[{diff:"D\0"+file+"\0"},/DIFF_MISMATCH/],[{tree:"120000 blob "+"c".repeat(40)+"\t"+file+"\0"},/TREE_INVALID/]]){
  const f=fixture(options);assert.throws(()=>applyReviewedRelease(f.options),pattern);
  assert.ok(!f.calls.some(a=>a.includes("checkout")));
 }
});
test("failed validation rolls code back and validates previous revision",()=>{
 const f=fixture({rejectValidation:true});
 assert.throws(()=>applyReviewedRelease(f.options),/RELEASE_VALIDATION_ROLLED_BACK/);
 assert.equal(f.current,before);assert.deepEqual(f.checks.map(x=>x.revision),[next,before]);
});
