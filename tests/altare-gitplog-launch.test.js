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

test("native recovery identifies only a known failing npm package without disclosing paths",()=>{
 const {nativeFailurePackage,run}=require("../scripts/altare-gitplog-launch.cjs");
 const stderr="npm error path /private/fixture-secret/node_modules/canvas\nnpm error gyp ERR! cwd /private/fixture-secret/node_modules/canvas\n";
 assert.equal(nativeFailurePackage({stderr}),"canvas");
 assert.equal(nativeFailurePackage({stderr:"npm error prebuild-install failed"}),null);
 assert.equal(nativeFailurePackage({stderr:stderr+"npm error path /private/node_modules/sharp\n"}),null);
 const logs=[];
 assert.throws(()=>run("/fixture","npm",["ci"],{log:x=>logs.push(x),invoke:()=>({status:1,stderr})}),e=>e.nativePackage==="canvas"&&e.message==="PREFLIGHT_NPM_CI_NATIVE_DEPENDENCY");
 assert.ok(logs.includes("[GITPLOG] NATIVE_PACKAGE canvas"));assert.ok(!logs.join("\n").includes("fixture-secret"));
});
test("native recovery never bypasses other packages or unclassified errors",()=>{
 const {installDependencies}=require("../scripts/altare-gitplog-launch.cjs");
 for(const pkg of ["sharp","whatsapp-rust-bridge"]){
  let calls=0;const error=Object.assign(Error("PREFLIGHT_NPM_CI_NATIVE_DEPENDENCY"),{nativePackage:pkg});
  assert.throws(()=>installDependencies("/fixture","/old",()=>{calls++;throw error;}),e=>e===error);
  assert.equal(calls,1);
 }
});
test("canvas recovery checks identical locks, transfers only the native binary and replays other lifecycle scripts",()=>{
 const {recoverCanvas}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"canvas-recovery-"));
 try{
  const old=path.join(root,"old"),stage=path.join(root,"stage");
  const lock={packages:{"node_modules/canvas":{version:"3.2.3",integrity:"sha512-PzE5nJZPz72YUAfo8oTp0u3fqqY7IzlTubneAihqDYAUcBk7ryeCmBbdJBEdaH0bptSOe2VT2Zwcb3UaFyaSWw==",resolved:"https://registry.npmjs.org/canvas/-/canvas-3.2.3.tgz",hasInstallScript:true},"node_modules/es5-ext":{hasInstallScript:true},"node_modules/protobufjs":{hasInstallScript:true}}};
  for(const p of [old,stage]){fs.mkdirSync(path.join(p,"node_modules/canvas"),{recursive:true});fs.writeFileSync(path.join(p,"package-lock.json"),JSON.stringify(lock));fs.writeFileSync(path.join(p,"node_modules/canvas/package.json"),JSON.stringify({name:"canvas",version:"3.2.3"}));}
  const source=path.join(old,"node_modules/canvas/build/Release");fs.mkdirSync(source,{recursive:true});const bytes=Buffer.from([0x7f,0x45,0x4c,0x46,0,1]);fs.writeFileSync(path.join(source,"canvas.node"),bytes);
  fs.writeFileSync(path.join(source,"other.node"),"must not be copied");
  const calls=[];recoverCanvas(stage,old,(cwd,cmd,args)=>calls.push({cwd,cmd,args}));
  const target=path.join(stage,"node_modules/canvas/build/Release");
  assert.deepEqual(fs.readFileSync(path.join(target,"canvas.node")),bytes);
  assert.deepEqual(fs.readdirSync(target),["canvas.node"]);
  assert.ok(calls.some(x=>x.cmd==="npm"&&x.args.includes("--ignore-scripts")));
  assert.ok(calls.some(x=>x.cmd==="npm"&&x.args.slice(0,3).join(" ")==="rebuild es5-ext protobufjs"));
  assert.equal(calls.filter(x=>x.args[0]==="-e").length,2);
  lock.packages["node_modules/other"]={hasInstallScript:true};fs.writeFileSync(path.join(stage,"package-lock.json"),JSON.stringify(lock));
  assert.throws(()=>recoverCanvas(stage,old,()=>assert.fail("unexpected command")),/CANVAS_LIFECYCLE_MISMATCH/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("unclassified native failure isolates lifecycle scripts and only recovers confirmed canvas build failure",()=>{
 const {installDependencies}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-isolation-"));
 try{
  const lock={packages:{"node_modules/canvas":{version:"3.2.3",integrity:"sha512-PzE5nJZPz72YUAfo8oTp0u3fqqY7IzlTubneAihqDYAUcBk7ryeCmBbdJBEdaH0bptSOe2VT2Zwcb3UaFyaSWw==",resolved:"https://registry.npmjs.org/canvas/-/canvas-3.2.3.tgz",hasInstallScript:true},"node_modules/es5-ext":{hasInstallScript:true},"node_modules/protobufjs":{hasInstallScript:true},"node_modules/fsevents":{hasInstallScript:true,optional:true,os:["darwin"]}}};
  fs.writeFileSync(path.join(root,"package-lock.json"),JSON.stringify(lock));
  for(const failCanvas of [false,true]){
   const calls=[],logs=[],recovered=[];
   installDependencies(root,"/old",(cwd,cmd,args)=>{
    calls.push(args.slice(0,2));
    if(calls.length===1)throw Error("PREFLIGHT_NPM_CI_NATIVE_DEPENDENCY");
    if(args[0]==="rebuild"&&args[1]==="canvas"&&failCanvas)throw Error("PREFLIGHT_NPM_REBUILD_CANVAS_NATIVE_DEPENDENCY");
   },{log:x=>logs.push(x),recover:(stage,source)=>recovered.push([stage,source])});
   assert.deepEqual(calls,[["ci","--foreground-scripts"],["ci","--ignore-scripts"],["rebuild","es5-ext"],["rebuild","protobufjs"],["rebuild","canvas"]]);
   assert.equal(recovered.length,failCanvas?1:0);
   assert.ok(logs.includes("[GITPLOG] NATIVE_INSTALL_ISOLATION OK"));
  }
  let calls=0;
  assert.throws(()=>installDependencies(root,"/old",(cwd,cmd,args)=>{
   calls++;if(calls===1)throw Error("PREFLIGHT_NPM_CI_NATIVE_DEPENDENCY");
   if(args[0]==="rebuild"&&args[1]==="es5-ext")throw Error("PREFLIGHT_NPM_REBUILD_ES5_EXT_NONZERO_EXIT");
  },{log(){},recover:()=>assert.fail("unexpected recovery")}),/PREFLIGHT_NPM_REBUILD_ES5_EXT_NONZERO_EXIT/);
  assert.equal(calls,3);
  lock.packages["node_modules/unreviewed"]={hasInstallScript:true};fs.writeFileSync(path.join(root,"package-lock.json"),JSON.stringify(lock));
  calls=0;assert.throws(()=>installDependencies(root,"/old",()=>{calls++;throw Error("PREFLIGHT_NPM_CI_NATIVE_DEPENDENCY");},{log(){}}),/UNREVIEWED_INSTALL_LIFECYCLE/);assert.equal(calls,1);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("native smoke probe exercises actual installed canvas, sharp and Gitplog without connecting",()=>{
 const {smokeNativeDependencies}=require("../scripts/altare-gitplog-launch.cjs");
 smokeNativeDependencies(path.resolve(__dirname,".."));
});

test("npm deprecation warnings cannot misclassify dependency failures as native compilation",()=>{
 const {failureReason,npmErrorCode}=require("../scripts/altare-gitplog-launch.cjs");
 const warn="npm warn deprecated prebuild-install@7.1.3: no longer maintained\n";
 assert.equal(failureReason({stderr:warn+"npm error code ETARGET\nnpm error notarget No matching version found"}),"NPM_VERSION_NOT_FOUND");
 assert.equal(failureReason({stderr:warn+"npm error code 1\nnpm error unexpected failure"}),"NONZERO_EXIT");
 assert.equal(failureReason({stderr:warn+"npm error code 128\nnpm error Host key verification failed."}),"GIT_ACCESS");
 assert.equal(failureReason({stderr:warn+"npm error code 1\nnpm error gyp ERR! build error"}),"NATIVE_DEPENDENCY");
 assert.equal(npmErrorCode({stderr:warn+"npm error code 128\n"}),"128");
 assert.equal(npmErrorCode({stderr:"npm error code SECRET_TOKEN"}),"UNKNOWN");
 assert.equal(npmErrorCode({debug:"123 error code ETARGET\n"}),"ETARGET");
});
test("npm uses scoped HTTPS rewrite for the exact public git dependency",()=>{
 const {npmTransportEnv}=require("../scripts/altare-gitplog-launch.cjs");
 const {spawnSync}=require("node:child_process");
 const env=npmTransportEnv({PATH:process.env.PATH,HOME:process.env.HOME,GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null"});
 for(const url of ["ssh://git@github.com/zqdevelopers/zq_baileys_helper.git","git@github.com:zqdevelopers/zq_baileys_helper.git"]){
  const r=spawnSync("git",["ls-remote","--get-url",url],{env,encoding:"utf8"});
  assert.equal(r.status,0);assert.equal(r.stdout.trim(),"https://github.com/zqdevelopers/zq_baileys_helper.git");
 }
 const other="ssh://git@github.com/example/other.git";
 const r=spawnSync("git",["ls-remote","--get-url",other],{env,encoding:"utf8"});
 assert.equal(r.status,0);assert.equal(r.stdout.trim(),other);
});

test("npm internal exits produce bounded redacted details and are not mistaken for canvas",()=>{
 const {npmDiagnosticLines,failureReason}=require("../scripts/altare-gitplog-launch.cjs");
 const result={stderr:"npm error Exit handler never called!\nnpm error token=fixture-secret\nnpm error https://username:password@github.com/private/repo\nnpm error /home/container/private/config\nnpm warn deprecated prebuild-install@7.1.3",debug:"13 verbose code 1\n14 info using npm@11.6.2"};
 assert.equal(failureReason(result),"NPM_INTERNAL_EXIT");
 const text=npmDiagnosticLines(result).join("\n");
 assert.match(text,/Exit handler never called/);assert.match(text,/npm@11\.6\.2/);
 for(const x of ["fixture-secret","username","password","/home/container","prebuild-install"])assert.ok(!text.includes(x),x);
 assert.ok(npmDiagnosticLines({stderr:Array.from({length:50},(_,i)=>"npm error "+i).join("\n")}).length<=16);
});
test("unknown npm exit retries once with isolated cache, removes only that cache and preserves previous installation",()=>{
 const {installDependencies}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"npm-fresh-cache-"));
 try{
  const old=path.join(root,"old");fs.mkdirSync(old);fs.writeFileSync(path.join(old,"sentinel"),"preserve");
  for(const fail of [false,true]){
   const calls=[],logs=[];let cache;
   const execute=(cwd,cmd,args)=>{
    calls.push(args);
    if(calls.length===1)throw Error("PREFLIGHT_NPM_CI_NONZERO_EXIT");
    cache=args[args.indexOf("--cache")+1];assert.ok(fs.existsSync(cache));assert.equal(path.dirname(cache),root);
    if(fail)throw Error("PREFLIGHT_NPM_CI_NONZERO_EXIT");
   };
   if(fail)assert.throws(()=>installDependencies(root,old,execute,{log:x=>logs.push(x)}),/PREFLIGHT_NPM_CI_NONZERO_EXIT/);
   else installDependencies(root,old,execute,{log:x=>logs.push(x)});
   assert.equal(calls.length,2);assert.ok(!fs.existsSync(cache));assert.equal(fs.readFileSync(path.join(old,"sentinel"),"utf8"),"preserve");
  }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("npm 12 EALLOWGIT is recognized and scoped project policy only admits reviewed dependency and scripts",()=>{
 const {createNpmInstallPolicy,npmErrorCode,failureReason,installDependencies}=require("../scripts/altare-gitplog-launch.cjs");
 const error={debug:'517 error code EALLOWGIT\n518 error Fetching packages of type "git" have been disabled'};
 assert.equal(npmErrorCode(error),"EALLOWGIT");assert.equal(failureReason(error),"NPM_GIT_POLICY");
 let attempts=0;assert.throws(()=>installDependencies("/fixture","/old",()=>{attempts++;throw Error("PREFLIGHT_NPM_CI_NPM_GIT_POLICY");}),/NPM_GIT_POLICY/);assert.equal(attempts,1);
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-npm-policy-"));
 try{
  const manifest={dependencies:{zqbaileys_helper:"github:zqdevelopers/zq_baileys_helper"}};
  const lock={packages:{"":{dependencies:manifest.dependencies},"node_modules/zqbaileys_helper":{version:"1.0.6",resolved:"git+ssh://git@github.com/zqdevelopers/zq_baileys_helper.git#3c82153fdc1c07eef2f342fb3c80b8b32839e4ee"},"node_modules/canvas":{version:"3.2.3",hasInstallScript:true},"node_modules/es5-ext":{version:"0.10.64",hasInstallScript:true},"node_modules/protobufjs":{version:"7.6.6",hasInstallScript:true}}};
  const p=path.join(root,"package.json"),l=path.join(root,"package-lock.json"),rc=path.join(root,".npmrc");
  fs.writeFileSync(p,JSON.stringify(manifest));fs.writeFileSync(l,JSON.stringify(lock));
  const before=fs.readFileSync(l,"utf8");
  const release=createNpmInstallPolicy(root);
  assert.equal(fs.readFileSync(rc,"utf8"),"allow-git=root\nallow-scripts=canvas@3.2.3,es5-ext@0.10.64,protobufjs@7.6.6\n");
  assert.equal(fs.statSync(rc).mode&0o777,0o600);
  assert.throws(()=>createNpmInstallPolicy(root),{code:"EEXIST"});release();assert.ok(!fs.existsSync(rc));assert.equal(fs.readFileSync(l,"utf8"),before);
  lock.packages["node_modules/other"]={resolved:"git+https://github.com/example/other.git#123"};fs.writeFileSync(l,JSON.stringify(lock));
  assert.throws(()=>createNpmInstallPolicy(root),/UNREVIEWED_GIT_DEPENDENCY/);assert.ok(!fs.existsSync(rc));
  delete lock.packages["node_modules/other"];lock.packages["node_modules/canvas"].version="9.9.9";fs.writeFileSync(l,JSON.stringify(lock));
  assert.throws(()=>createNpmInstallPolicy(root),/UNREVIEWED_INSTALL_LIFECYCLE/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("auth inventory distinguishes absent credentials and counts without revealing session filenames",()=>{
 const {authInventorySummary,validateAuthInventory}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-auth-inventory-"));
 try{
  const logs=[],log=x=>logs.push(x);
  fs.writeFileSync(path.join(root,"session-private-fixture.json"),"{}");
  assert.throws(()=>validateAuthInventory(root,{log}),/AUTH_CREDS_MISSING/);
  assert.ok(!logs.join("\n").includes("session-private-fixture"));
  fs.writeFileSync(path.join(root,"creds.json"),'{"registered":true}');
  assert.deepEqual(authInventorySummary(root),{count:2,hasCreds:true,directories:0,jsonFiles:2});
  assert.equal(validateAuthInventory(root,{log}).hasCreds,true);
  fs.unlinkSync(path.join(root,"creds.json"));fs.symlinkSync(path.join(root,"session-private-fixture.json"),path.join(root,"creds.json"));
  assert.throws(()=>validateAuthInventory(root,{log}),/AUTH_CREDS_MISSING/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("auth copy preserves auxiliary files, punctuation, Unicode and zero-byte entries without altering source",()=>{
 const {inventory,copyAuth,safeAuthBasename}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-auth-mixed-"));
 try{
  const source=path.join(root,"source"),dest=path.join(root,"dest");fs.mkdirSync(source);
  const files={"creds.json":'{"registered":true}',"session-fixture:2.json":"{}","session-fixture.json.bak":"backup",".fixture.tmp":"","chave com espaço.json":"{}","chave-á.backup":"extra","empty-fixture.json":""};
  for(const [name,value] of Object.entries(files))fs.writeFileSync(path.join(source,name),value);
  const before=inventory(source);
  assert.equal(copyAuth(source,dest),Object.keys(files).length);
  assert.deepEqual(inventory(source),before);assert.deepEqual(inventory(dest),before);
  for(const [name,value] of Object.entries(files)){
   assert.equal(fs.readFileSync(path.join(dest,name),"utf8"),value);
   assert.equal(fs.statSync(path.join(dest,name)).mode&0o777,0o600);
  }
  for(const name of ["","..",".","../creds.json","a/b","a\\b","bad\nname","a\u0000b","a".repeat(256)])assert.equal(safeAuthBasename(name),false);
  fs.symlinkSync(path.join(source,"creds.json"),path.join(source,"linked.bak"));
  assert.throws(()=>inventory(source),/AUTH_FILE_INVALID/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("invalid auth inventory fails before fetching or installing any dependencies",()=>{
 const {prepareInstall}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-early-auth-"));
 try{
  const auth=path.join(root,"runner-candidate-5702786/src/sessions/local-session-nova");fs.mkdirSync(auth,{recursive:true});
  fs.writeFileSync(path.join(auth,"creds.json"),'{"registered":true}');
  fs.mkdirSync(path.join(auth,"unexpected-directory"));
  assert.throws(()=>prepareInstall({root,ensureStopped(){},execute(){assert.fail("must not run installer");}}),/AUTH_FILE_INVALID/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("menu-only upgrade keeps activated session and dependency lock, refuses out-of-scope changes",()=>{
 const {upgradeExistingMenu,MENU_REVISION,MENU_UPDATE_PATHS,recordActivation,inventory}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-menu-upgrade-"));
 try{
  const app=path.join(root,"runner-gitplog-a6350f2"),auth=path.join(app,"src/sessions/local-session-nova");
  fs.mkdirSync(auth,{recursive:true});fs.writeFileSync(path.join(auth,"creds.json"),'{"registered":true,"fixture":"latest"}');
  const before=inventory(auth);
  let current=TARGET,scope=MENU_UPDATE_PATHS.join("\n"),local="",calls=[];
  const options={root,ensureStopped(){},execute(cwd,cmd,args){
   assert.equal(cwd,app);assert.notEqual(cmd,"npm");calls.push(args);
   if(args[0]==="rev-parse")return args[1]==="FETCH_HEAD"?MENU_REVISION:current;
   if(args[0]==="diff")return scope;
   if(args[0]==="status")return local;
   if(args.includes("checkout")){assert.ok(!args.includes("--force"));current=MENU_REVISION;}
  }};
  assert.throws(()=>upgradeExistingMenu(options),/MENU_UPDATE_REQUIRES_MIGRATED_SESSION/);
  recordActivation(root);
  scope+="\npackage-lock.json";assert.throws(()=>upgradeExistingMenu(options),/MENU_UPDATE_SCOPE_MISMATCH/);assert.equal(current,TARGET);
  scope=MENU_UPDATE_PATHS.join("\n");local=" M src/utils/gitplogMenuCard.js";assert.throws(()=>upgradeExistingMenu(options),/MENU_UPDATE_LOCAL_CHANGES/);assert.equal(current,TARGET);
  local="";upgradeExistingMenu(options);assert.equal(current,MENU_REVISION);assert.deepEqual(inventory(auth),before);
  const count=calls.length;upgradeExistingMenu(options);assert.equal(calls.length,count+1);assert.deepEqual(inventory(auth),before);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("AI release updates only the activated Gitplog checkout with exact reviewed diffs and preserves live auth",()=>{
 const {AI_REVISION,AI_UPDATE_PATHS,upgradeExistingAi,recordActivation,inventory}=require("../scripts/altare-gitplog-launch.cjs");
 for(const [base,paths] of Object.entries(AI_UPDATE_PATHS)){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-ai-release-"));
  try{
   const app=path.join(root,"runner-gitplog-a6350f2"),auth=path.join(app,"src/sessions/local-session-nova");
   fs.mkdirSync(auth,{recursive:true});fs.writeFileSync(path.join(auth,"creds.json"),'{"registered":true,"fixture":"current"}');
   const before=inventory(auth),calls=[];let current=base,changed=paths,dirty="",badFetch=false,fail=false,packageFail=false,commits=0,rollbacks=0;
   const options={root,ensureStopped(){},beginPackage(){if(packageFail)throw Error("package fixture");return {commit(){commits++;},rollback(){rollbacks++;}};},verifyPackage(){},verifyAuth(cwd,dir){assert.equal(cwd,app);assert.equal(dir,auth);if(fail)throw Error("auth fixture");},execute(cwd,cmd,args){
    assert.equal(cwd,app);assert.notEqual(cmd,"npm");calls.push(args);
    if(args[0]==="rev-parse")return args[1]==="FETCH_HEAD"?(badFetch?base:AI_REVISION):current;
    if(args[0]==="status")return dirty;
    if(args[0]==="diff")return changed.join("\n");
    if(args.includes("checkout")){assert.ok(!args.includes("--force"));current=args.at(-1);}
   }};
   assert.throws(()=>upgradeExistingAi(options),/AI_UPDATE_REQUIRES_MIGRATED_SESSION/);
   recordActivation(root);
   const currentPackageBases=["d46296daff8fae767861ad0aa364b246e62bc7ec","b83e801ce6837934b54f0423eeb6884f58fe60cf"];
   const needsDependencyUpdate=!currentPackageBases.includes(base);
   assert.equal(paths.includes("package.json"),needsDependencyUpdate);
   assert.equal(paths.includes("package-lock.json"),needsDependencyUpdate);
   if(!needsDependencyUpdate){
    assert.ok(paths.includes("src/utils/runnerLocalMedia.js"));
    assert.ok(paths.includes("src/utils/runnerMediaFlow.js"));
    assert.ok(paths.includes("tests/runner-local-media.test.js"));
    assert.ok(paths.includes("tests/runner-media-current-flow.test.js"));
   }
   assert.ok(!paths.some(p=>/^src\/(?:sessions|config|database\/storage)\//.test(p)));
   changed=[...paths,"unreviewed.js"];assert.throws(()=>upgradeExistingAi(options),/AI_UPDATE_SCOPE_MISMATCH/);assert.equal(current,base);
   changed=paths;dirty=" M src/utils/aiChatbot.js";assert.throws(()=>upgradeExistingAi(options),/AI_UPDATE_LOCAL_CHANGES/);assert.equal(current,base);
   dirty="";badFetch=true;assert.throws(()=>upgradeExistingAi(options),/AI_UPDATE_FETCH_MISMATCH/);assert.equal(current,base);
   badFetch=false;fail=true;assert.throws(()=>upgradeExistingAi(options),/AI_UPDATE_CHECK_FAILED_ROLLED_BACK/);assert.equal(current,base);
   assert.equal(rollbacks,1);assert.equal(commits,0);assert.deepEqual(inventory(auth),before);
   fail=false;packageFail=true;assert.throws(()=>upgradeExistingAi(options),/AI_UPDATE_CHECK_FAILED_ROLLED_BACK/);assert.equal(current,base);assert.equal(commits,0);
   packageFail=false;upgradeExistingAi(options);assert.equal(current,AI_REVISION);assert.equal(commits,1);assert.deepEqual(inventory(auth),before);
   const expectedChecks=paths.filter(p=>/\.(?:js|cjs|mjs)$/.test(p));
   for(const name of expectedChecks)assert.ok(calls.some(a=>a[0]==="--check"&&a[1]===name),"missing syntax validation: "+name);
   if(base==="281bead68258b86f9291a1360052dccdae09b200"){
    assert.equal(paths.length,20);
    assert.ok(paths.includes("figurinha-com-som/lib/soundSticker.mjs"));
    assert.ok(paths.includes("src/utils/runnerMediaFlow.js"));
    assert.ok(!paths.includes("src/utils/aiProviders.js"));
   }
   if(base==="d0985de5ba829d6af11159a105f154e5d23ae10b"){
    assert.equal(paths.length,13);
    assert.ok(paths.includes("src/utils/runnerApi.js"));
    assert.ok(paths.includes("packages/runner-baileys/gitplog-sound-sticker.js"));
    assert.ok(!paths.includes("figurinha-com-som/lib/soundSticker.mjs"));
   }
   if(base==="0b782586d327775903b4a72ea26453e57831f93e"||base==="2c8c210ddb6b8561c0598a59ded943297bbe3763"){
    assert.ok(paths.includes("src/utils/runnerLocalMedia.js"));
    assert.ok(paths.includes("src/commands/member/play.js"));
    assert.ok(paths.includes("tests/runner-local-media.test.js"));
   }
   if(base==="e663098a5ff8b59894070cebf3cc156b681fb09b"||base==="3fe325f0dc64ca1ef120bb74d529b4fa8dea62e4"){
    assert.ok(paths.includes("src/utils/runnerLocalMedia.js"));
    assert.ok(paths.includes("src/utils/runnerMediaFlow.js"));
    assert.ok(paths.includes("tests/runner-local-media.test.js"));
   }
   assert.ok(calls.some(a=>a.includes("check-lock")));
   const count=calls.length;upgradeExistingAi(options);assert.ok(!calls.slice(count).some(a=>a.includes("checkout")||a.includes("fetch")));
   assert.deepEqual(inventory(auth),before);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
 }
});

test("runtime guard permits the valid customized bot name without changing its bytes",()=>{
 const {validateRuntimeChanges}=require("../scripts/altare-gitplog-launch.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-custom-name-"));
 try{
  fs.mkdirSync(path.join(root,"src/config"),{recursive:true});
  const file=path.join(root,"src/config/bot-name.json"),value='{"name":"Meu Bot"}\n';
  fs.writeFileSync(file,value);
  validateRuntimeChanges(root," M src/config/bot-name.json");
  validateRuntimeChanges(root," M src/config/config.js\n M src/config/bot-name.json\n");
  assert.equal(fs.readFileSync(file,"utf8"),value);
  for(const status of [" M src/utils/aiProviders.js","M  src/config/bot-name.json"," D src/config/bot-name.json","?? src/config/bot-name.json","R  src/other.js -> src/config/bot-name.json"," M src/other/src/config/config.js"," M package-lock.json"," M src/config/bot-name.json\n M src/utils/aiProviders.js"])assert.throws(()=>validateRuntimeChanges(root,status),/LOCAL_CHANGES_PRESENT/);
  for(const bad of ["{", '{"name":""}', '{"name":"a","extra":true}',JSON.stringify({name:"x".repeat(41)}),JSON.stringify({name:"a\nb"}),JSON.stringify({name:12})]){
   fs.writeFileSync(file,bad);assert.throws(()=>validateRuntimeChanges(root," M src/config/bot-name.json"),/BOT_NAME_CONFIG_INVALID/);
  }
  fs.unlinkSync(file);fs.symlinkSync(path.join(root,"other.json"),file);
  assert.throws(()=>validateRuntimeChanges(root," M src/config/bot-name.json"),/BOT_NAME_CONFIG_INVALID/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("Git status capture preserves the leading unstaged status column",()=>{
 const {run}=require("../scripts/altare-gitplog-launch.cjs");
 const out=run("/fixture","git",["status","--porcelain"],{capture:true,log(){},invoke:()=>({status:0,stdout:" M src/config/bot-name.json\n"})});
 assert.equal(out," M src/config/bot-name.json");
});

test("DisTube isolated package update rejects a tampered archive without replacing installed SDK",()=>{
 const {beginDistubeUpdate}=require("../scripts/altare-gitplog-launch.cjs");
 const app=fs.mkdtempSync(path.join(os.tmpdir(),"distube-update-"));
 try{
  const installed=path.join(app,"node_modules","@distube","ytdl-core");
  fs.mkdirSync(installed,{recursive:true});
  const original=JSON.stringify({name:"@distube/ytdl-core",version:"5.2.1"});
  fs.writeFileSync(path.join(installed,"package.json"),original);
  assert.throws(()=>beginDistubeUpdate(app,(cwd,cmd,args)=>{
   assert.equal(cmd,"npm");assert.equal(args[0],"pack");assert.ok(args.includes("--ignore-scripts"));
   fs.writeFileSync(path.join(cwd,"distube-ytdl-core-5.2.3.tgz"),"tampered fixture");
  }),/DISTUBE_INTEGRITY_MISMATCH/);
  assert.equal(fs.readFileSync(path.join(installed,"package.json"),"utf8"),original);
  assert.deepEqual(fs.readdirSync(path.dirname(installed)),["ytdl-core"]);
 }finally{fs.rmSync(app,{recursive:true,force:true});}
});
