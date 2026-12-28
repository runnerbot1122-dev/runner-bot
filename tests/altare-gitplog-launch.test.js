"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {TARGET,applyGitplogProfile,acquireLock,applyLocalVoicePolicy,summarizeAiRuntime}=require("../scripts/altare-gitplog-launch.cjs");
test("launcher pins approved snapshot and preserves existing AI and media configuration",()=>{
 assert.equal(TARGET,"3514ed5c89c458a250ebac0f55af2d69190dabc6");
 const env={RUNNER_SDK:"baileys",GEMINI_API_KEY:"fixture",OPENROUTER_API_KEY:"fixture",NVIDIA_API_KEY:"fixture",RUNNER_MEDIA_API_KEY:"fixture",RUNNER_ALTARE_PAIRING:"true",BOT_DEV_POLL_ACCEPTANCE:"true"};
 applyGitplogProfile(env);applyLocalVoicePolicy(env,true);
 assert.equal(env.RUNNER_SDK,"gitplog");assert.equal(env.RUNNER_GITPLOG_LIVE_SESSION,"local-session-nova");assert.equal(env.RUNNER_ALTARE_PAIRING,"false");assert.equal(env.BOT_DEV_POLL_ACCEPTANCE,"false");assert.equal(env.RUNNER_MEDIA_API_KEY,"fixture");
 assert.deepEqual(summarizeAiRuntime(env).naturalDefaultChain,["gemini","openrouter","nvidia"]);assert.equal(env.BOT_LOCAL_TRANSCRIPTION,"true");
});
test("exclusive launcher lock cannot be acquired twice and releases idempotently",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-launch-lock-"));
 try{const release=acquireLock(root);assert.throws(()=>acquireLock(root),{code:"EEXIST"});release();release();acquireLock(root)();}finally{fs.rmSync(root,{recursive:true,force:true});}
});
