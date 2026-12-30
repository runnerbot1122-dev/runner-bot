"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {applyReviewedRelease,validatePlan,REPO}=require("../scripts/altare-reviewed-release.cjs");
const {PERMANENT_BASELINE,PERMANENT_BOOTSTRAP_PATHS,permanentModule,permanentBootstrapPlan,permanentRelease}=require("../scripts/altare-permanent-launch.cjs");
test("initial launcher targets the group-enabled snapshot and contains group IPC policy",()=>{
 assert.equal(PERMANENT_BASELINE,"5a4e012d1762fb447b1c0045f160daeeeaf99b53");
 assert.ok(PERMANENT_BOOTSTRAP_PATHS.includes("src/utils/altareReportTable.js"));
 assert.ok(PERMANENT_BOOTSTRAP_PATHS.includes("tests/altare-group-maintenance.test.js"));
 assert.ok(PERMANENT_BOOTSTRAP_PATHS.every(permanentModule("reviewed").safePath));
 assert.throws(()=>validatePlan({schema:1,revision:["a".repeat(40)],from:{["b".repeat(40)]:["src/utils/example.js"]}}),/PLAN_INVALID/);
});
test("actual local Git refuses to overwrite an ignored runtime file during code update",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-checkout-"));
 const run=args=>execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","pipe"],env:{...process.env,GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",GIT_TERMINAL_PROMPT:"0"}});
 const file="src/utils/example.js";
 try{
  run(["init","-q"]);run(["config","user.name","Fixture"]);run(["config","user.email","fixture@example.invalid"]);
  fs.mkdirSync(path.join(root,"src/utils"),{recursive:true});
  fs.writeFileSync(path.join(root,".gitignore"),file+"\n");
  run(["add",".gitignore"]);run(["commit","-qm","base"]);
  const before=run(["rev-parse","HEAD"]).trim();
  fs.writeFileSync(path.join(root,file),"module.exports=1;\n");
  run(["add","-f",file]);run(["commit","-qm","candidate"]);
  const target=run(["rev-parse","HEAD"]).trim();
  run(["checkout","--detach",before]);
  fs.mkdirSync(path.join(root,"src/utils"),{recursive:true});
  fs.writeFileSync(path.join(root,file),"local state\n");
  const git=args=>{
   if(args.includes("fetch")){
    assert.ok(args.includes(REPO));run(["fetch","--no-tags",root,target]);return "";
   }
   const out=run(args);
   return args[0]==="status"?out.replace(/\r?\n$/,""):out.trim();
  };
  const plan={schema:1,revision:target,from:{[before]:[file]}};
  for(const apply of [applyReviewedRelease,permanentModule("reviewed").applyReviewedRelease]){
   assert.throws(()=>apply({plan,git,ensureStopped(){},validate(){}}),/VALIDATION_ROLLED_BACK/);
   assert.equal(run(["rev-parse","HEAD"]).trim(),before);
   assert.equal(fs.readFileSync(path.join(root,file),"utf8"),"local state\n");
  }
  fs.unlinkSync(path.join(root,file));
  assert.equal(applyReviewedRelease({plan,git,ensureStopped(){},validate(){}}).revision,target);
  assert.equal(fs.readFileSync(path.join(root,file),"utf8"),"module.exports=1;\n");
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("existing private-only supervisor revision has an explicit forward bootstrap plan",()=>{
 const old="2dfee7e401026e3d9a90b4b1daf582bfa83724a7",plan=permanentBootstrapPlan(old);
 assert.equal(plan.revision,PERMANENT_BASELINE);
 assert.deepEqual(plan.from[old],["docs/altare-permanent-manager.md","scripts/altare-durable-release.cjs","scripts/altare-permanent-launch.cjs","scripts/altare-reviewed-release.cjs","src/commands/owner/checkupdate.js","src/commands/owner/diagnostico.js","src/commands/owner/logs.js","src/commands/owner/reiniciar.js","src/commands/owner/rollback.js","src/commands/owner/versao.js","src/utils/altareAdmin.js","src/utils/altareReleasePreview.js","src/utils/altareReportTable.js","src/utils/altareSupervisorCommands.js","src/utils/altareSupervisorDelivery.js","src/utils/altareSupervisorProtocol.js","src/utils/altareUpdateProgress.js","src/utils/menus/dono.js","tests/altare-bootstrap-integration.test.js","tests/altare-group-maintenance.test.js","tests/altare-maintenance-aliases.test.js","tests/altare-permanent-launch.test.js","tests/altare-release-preview.test.js"]);
 assert.ok(plan.from[old].includes("src/commands/owner/versao.js"));
 assert.ok(plan.from[old].includes("src/utils/altareSupervisorDelivery.js"));
 assert.equal(permanentBootstrapPlan(PERMANENT_BASELINE),null);
 assert.equal(permanentBootstrapPlan("f".repeat(40)),null);
});

test("startup with persisted old supervisor state actually performs migration and preserves session",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-old-supervisor-"));
 const old="2dfee7e401026e3d9a90b4b1daf582bfa83724a7",next=PERMANENT_BASELINE,paths=permanentBootstrapPlan(old).from[old];
 const auth=path.join(root,"runner-gitplog-a6350f2","src","sessions","local-session-nova");
 const store=permanentModule("durable").createStateStore(root);
 let head=old,checkouts=0;
 try{
  fs.mkdirSync(auth,{recursive:true});fs.writeFileSync(path.join(auth,"creds.json"),"fixture-auth");
  store.write({schema:1,active:old,previous:null,pending:null});
  const execute=(dir,bin,args)=>{
   if(bin!=="git")return "";
   if(args[0]==="rev-parse")return args[1]==="FETCH_HEAD"?next:head;
   if(args[0]==="status")return "";
   if(args[0]==="diff")return paths.map(p=>"M\0"+p+"\0").join("");
   if(args[0]==="ls-tree")return paths.map(p=>"100644 blob "+"a".repeat(40)+"\t"+p+"\0").join("");
   if(args.includes("fetch"))return "";
   if(args.includes("checkout")){head=args.at(-1);checkouts++;return "";}
   throw Error("unexpected git");
  };
  const manager=permanentRelease(root,{execute,ensureStopped(){},verifyAuth(){},verifyPackage(){},prepare({runtimeRevision}){assert.equal(runtimeRevision,head);},upgradeLegacy(){throw Error("must not reinstall existing session");}});
  assert.deepEqual(manager.initialize(),{revision:next,bootstrap:true});
  assert.deepEqual(store.read().pending,{from:old,to:next});
  assert.equal(store.read().active,old);
  manager.confirmBootstrap();
  assert.deepEqual(store.read(),{schema:1,active:next,previous:null,pending:null});
  assert.deepEqual(manager.initialize(),{revision:next,bootstrap:false});
  assert.equal(checkouts,1);
  assert.equal(fs.readFileSync(path.join(auth,"creds.json"),"utf8"),"fixture-auth");
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
