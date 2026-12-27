"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {targetCommit,expectedChanges,updateCandidate,applyLocalVoicePolicy,summarizeAiRuntime}=require("../scripts/altare-multimodal-launch");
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

test("older supported release has its own exact diff and upgrades without a forced checkout",()=>{
 const previous=Object.keys(expectedChanges)[1];
 const {calls,run}=fixture({current:previous,diff:expectedChanges[previous]});
 updateCandidate(run);assert.ok(calls.some(a=>a[0]==="git"&&a[1]==="checkout"&&a[3]===targetCommit));
});
test("local voice reply is only enabled after verified local transcription readiness",()=>{
 const env={BOT_LOCAL_TRANSCRIPTION:"true",BOT_LOCAL_VOICE_REPLY:"true"};
 applyLocalVoicePolicy(env,false);assert.equal(env.BOT_LOCAL_TRANSCRIPTION,undefined);assert.equal(env.BOT_LOCAL_VOICE_REPLY,"false");
 applyLocalVoicePolicy(env,true);assert.equal(env.BOT_LOCAL_TRANSCRIPTION,"true");assert.equal(env.BOT_LOCAL_VOICE_REPLY,"true");
});
test("effective AI status shows real default chain and local speech mode without key values",()=>{
 const secret="fake-test-secret";
 const env={OPENROUTER_API_KEY:secret,GROQ_API_KEY:secret,BOT_LOCAL_TRANSCRIPTION:"true",BOT_LOCAL_VOICE_REPLY:"true",BOT_AI_PROGRESSIVE_TEXT:"true",BOT_VOICE_TTS:"false"};
 const status=summarizeAiRuntime(env);
 assert.deepEqual(status,{naturalDefaultChain:["openrouter"],otherConfiguredTextProviders:["groq"],localTranscription:true,localVoiceReply:true,progressiveText:true,personalization:true,tts:false});
 assert.ok(!JSON.stringify(status).includes(secret));
 assert.deepEqual(summarizeAiRuntime({}).naturalDefaultChain,[]);
});

test("Gemini remains configured alongside verified local Whisper and other text providers",()=>{
 const env={GEMINI_API_KEY:"fake-gemini-key",GEMINI_MODEL:"configured-model",OPENROUTER_API_KEY:"fake-openrouter-key",NVIDIA_API_KEY:"fake-nvidia-key"};
 applyLocalVoicePolicy(env,false);applyLocalVoicePolicy(env,true);
 assert.equal(env.GEMINI_API_KEY,"fake-gemini-key");
 assert.equal(env.GEMINI_MODEL,"configured-model");
 const status=summarizeAiRuntime(env);
 assert.deepEqual(status.naturalDefaultChain,["gemini","openrouter","nvidia"]);
 assert.equal(status.localVoiceReply,true);
 assert.ok(!JSON.stringify(status).includes("fake-"));
 const source=require("node:fs").readFileSync(require.resolve("../scripts/altare-multimodal-launch"),"utf8");
 assert.doesNotMatch(source,/delete\s+env\.GEMINI_API_KEY/);
});
test("all supported snapshots include exact changes and run new Agent tests during upgrade",()=>{
 for(const [base,diff] of Object.entries(expectedChanges)){
  const {calls,run}=fixture({current:base,diff});updateCandidate(run);
  assert.ok(calls.some(a=>a.includes("tests/ai-task-ledger.test.js")));
  assert.ok(calls.some(a=>a.includes("tests/ai-portable-agent.test.js")));
  assert.ok(calls.some(a=>a[0]==="git"&&a[1]==="checkout"&&a[3]===targetCommit));
 }
});
