"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {targetCommit,expectedChanges,updateCandidate}=require("../scripts/altare-multimodal-launch");
const [base]=Object.keys(expectedChanges),changed=expectedChanges[base];
function fixture({current=base,diff=changed,dirty="",failTest=false,wrongFetch=false}={}){
 const calls=[];
 const run=(cmd,args,capture=false)=>{
  calls.push([cmd,...args]);
  if(cmd==="git"&&args[0]==="rev-parse")return args[1]==="HEAD"?current:wrongFetch?base:targetCommit;
  if(cmd==="git"&&args[0]==="diff")return diff.join("\n");
  if(cmd==="git"&&args[0]==="status")return dirty;
  if(failTest&&args[0]==="--test")throw Error("fixture");
  return capture?"":undefined;
 };
 return {calls,run};
}
test("exact known release accepts only verified snapshot and tests without changing dependencies",()=>{
 const {calls,run}=fixture();updateCandidate(run);
 assert.ok(calls.some(a=>a[0]==="git"&&a[1]==="checkout"&&a[3]===targetCommit));
 assert.ok(calls.some(a=>a.includes("tests/ai-reply-personalization.test.js")));
 assert.ok(calls.some(a=>a.includes("tests/signed-media-storage.test.js")));
 assert.ok(!calls.some(a=>a[0]==="npm"||a.includes("--force")));
 assert.ok(!changed.some(p=>/^(?:package(?:-lock)?\.json|src\/sessions\/|src\/config\/|src\/database\/storage\/|\.env$)/.test(p)));
});
test("unknown snapshot, unexpected diff, dirty tree and mismatched fetch fail before checkout",()=>{
 for(const [options,reason] of [[{current:"0".repeat(40)},/CANDIDATE_MISMATCH/],[{diff:[...changed,"package.json"]},/UNEXPECTED_CHANGED_FILES/],[{dirty:" M src/utils/aiVision.js"},/LOCAL_CHANGES_PRESENT/],[{wrongFetch:true},/FETCH_MISMATCH/]]){
  const {calls,run}=fixture(options);
  assert.throws(()=>updateCandidate(run),reason);
  assert.ok(!calls.some(a=>a[0]==="git"&&a[1]==="checkout"));
 }
});
test("test failure rolls back to exact original snapshot and an already installed snapshot is checked for changes",()=>{
 const failed=fixture({failTest:true});
 assert.throws(()=>updateCandidate(failed.run),/UPDATE_TEST_FAILED_ROLLED_BACK/);
 assert.deepEqual(failed.calls.at(-1),["git","checkout","--detach",base]);
 const installed=fixture({current:targetCommit});
 updateCandidate(installed.run);
 assert.ok(!installed.calls.some(a=>a[1]==="fetch"||a[1]==="checkout"));
 assert.throws(()=>updateCandidate(fixture({current:targetCommit,dirty:" M src/utils/aiVision.js"}).run),/LOCAL_CHANGES_PRESENT/);
});
