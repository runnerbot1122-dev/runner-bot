"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {TARGET,applyGitplogProfile,acquireLock,applyLocalVoicePolicy,summarizeAiRuntime}=require("../scripts/altare-gitplog-launch.cjs");
test("launcher pins approved snapshot and preserves existing AI and media configuration",()=>{
 assert.equal(TARGET,"a6350f273cbd46d586ce6b4efde6799a1f4ffdcc");
 const env={RUNNER_SDK:"baileys",GEMINI_API_KEY:"fixture",OPENROUTER_API_KEY:"fixture",NVIDIA_API_KEY:"fixture",RUNNER_MEDIA_API_KEY:"fixture",RUNNER_ALTARE_PAIRING:"true",BOT_DEV_POLL_ACCEPTANCE:"true"};
 applyGitplogProfile(env);applyLocalVoicePolicy(env,true);
 assert.equal(env.RUNNER_SDK,"gitplog");assert.equal(env.RUNNER_GITPLOG_LIVE_SESSION,"local-session-nova");assert.equal(env.RUNNER_ALTARE_PAIRING,"false");assert.equal(env.BOT_DEV_POLL_ACCEPTANCE,"false");assert.equal(env.RUNNER_MEDIA_API_KEY,"fixture");
 assert.deepEqual(summarizeAiRuntime(env).naturalDefaultChain,["gemini","openrouter","nvidia"]);assert.equal(env.BOT_LOCAL_TRANSCRIPTION,"true");
});
test("exclusive launcher lock cannot be acquired twice and releases idempotently",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-launch-lock-"));
 try{const release=acquireLock(root);assert.throws(()=>acquireLock(root),{code:"EEXIST"});release();release();acquireLock(root)();}finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("activation record prevents fallback to an obsolete source after migrated session loss",()=>{
 const {recordActivation,assertMigrationContinuity}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-activation-"));
 try{
  assert.doesNotThrow(()=>assertMigrationContinuity(root,false));
  recordActivation(root);recordActivation(root);
  assert.equal(fs.statSync(path.join(root,".altare-gitplog-activated.json")).mode&0o777,0o600);
  assert.throws(()=>assertMigrationContinuity(root,false),/MIGRATED_SESSION_MISSING/);
  assert.doesNotThrow(()=>assertMigrationContinuity(root,true));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("isolated install and restart preserve updated session, never reinstall or recopy old auth",()=>{
 const {prepareInstall,recordActivation,inventory}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-install-"));
 try{
  const old=path.join(root,"runner-candidate-5702786"),next=path.join(root,"runner-gitplog-a6350f2");
  const src=path.join(old,"src/sessions/local-session-nova"),dest=path.join(next,"src/sessions/local-session-nova");
  fs.mkdirSync(src,{recursive:true});fs.mkdirSync(path.join(old,"src/config"),{recursive:true});
  fs.writeFileSync(path.join(src,"creds.json"),'{"registered":true,"fixture":"initial"}');
  fs.writeFileSync(path.join(old,"src/config/config.js"),'module.exports={sessionName:"local-session-nova"};');
  const before=inventory(src),calls=[];
  const options={root,ensureStopped(){},verifyAuth(app,auth){assert.ok(fs.existsSync(path.join(auth,"creds.json")));},execute(cwd,cmd,args,opts){
   calls.push([cmd,...args]);
   if(cmd==="git"&&args[0]==="rev-parse")return TARGET;
   if(cmd==="git"&&args[0]==="status")return "";
   if(cmd==="git"&&args.includes("checkout")){fs.mkdirSync(path.join(cwd,"src/config"),{recursive:true});}
   return undefined;
  }};
  prepareInstall(options);
  assert.deepEqual(inventory(dest),before);assert.deepEqual(inventory(src),before);
  assert.equal(calls.filter(x=>x[0]==="npm").length,1);
  recordActivation(root);
  fs.writeFileSync(path.join(dest,"creds.json"),'{"registered":true,"fixture":"advanced"}');
  const advanced=inventory(dest);
  prepareInstall(options);
  assert.deepEqual(inventory(dest),advanced);assert.deepEqual(inventory(src),before);
  assert.equal(calls.filter(x=>x[0]==="npm").length,1);
  fs.rmSync(next,{recursive:true,force:true});
  assert.throws(()=>prepareInstall(options),/MIGRATED_SESSION_MISSING/);
  assert.deepEqual(inventory(src),before);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("launcher checks actual Gitplog registered synthetic credentials in a disposable copy",async()=>{
 const {checkAuthCopy,inventory}=require("../scripts/altare-gitplog-launch.cjs");
 const sdk=require("gitplog"),root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-real-auth-"));
 try{
  const {state,saveCreds}=await sdk.useMultiFileAuthState(root);
  state.creds.registered=true;state.creds.me={id:"555@s.whatsapp.net",name:"Fixture"};
  await saveCreds();
  const before=inventory(root);
  checkAuthCopy(path.resolve(__dirname,".."),root);
  assert.deepEqual(inventory(root),before);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("launcher diagnostics expose only reviewed stage and error class, never raw credentials or command args",()=>{
 const {run,commandStage}=require("../scripts/altare-gitplog-launch.cjs");
 const logs=[],log=x=>logs.push(x);
 const secret="fixture-private-token";
 assert.equal(commandStage("git",["-c","core.hooksPath=/dev/null","fetch","--depth=1",secret]),"GIT_FETCH");
 assert.throws(()=>run("/fixture","git",["fetch",secret],{log,invoke:()=>({status:128,stderr:"fatal: Could not resolve host "+secret})}),/PREFLIGHT_GIT_FETCH_DNS/);
 assert.deepEqual(logs,["[GITPLOG] STEP GIT_FETCH START","[GITPLOG] STEP GIT_FETCH FAILED reason=DNS exit=128"]);
 assert.ok(!logs.join("\n").includes(secret));
 assert.throws(()=>run("/fixture","npm",["ci"],{log,invoke:()=>({status:1,stderr:"gyp ERR! "+secret})}),/PREFLIGHT_NPM_CI_NATIVE_DEPENDENCY/);
 assert.throws(()=>run("/fixture","npm",["ci"],{log,invoke:()=>({status:null,error:{code:"ETIMEDOUT"}})}),/PREFLIGHT_NPM_CI_TIMEOUT/);
 assert.throws(()=>run("/fixture",process.execPath,["/tmp/check.cjs","/tmp/private"],{log,invoke:()=>({status:1,stderr:"AUTH_COMPATIBILITY_FAILED"})}),/PREFLIGHT_LOCAL_AUTH_COPY_AUTH_COMPATIBILITY/);
 assert.ok(!logs.join("\n").includes(secret));
 assert.equal(run("/fixture","git",["rev-parse","HEAD"],{capture:true,log,invoke:()=>({status:0,stdout:"abc\n"})}),"abc");
});
