"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {DEPENDENCY_FROM,DEPENDENCY_TO,DEPENDENCY_PATHS,dependencyBootstrapPlan,permanentModule,permanentRelease}=require("../scripts/altare-btch-migration-launch.cjs");
test("dependency release allows only the exact pinned forward transition",()=>{
 const r=permanentModule("reviewed"),plan=dependencyBootstrapPlan(DEPENDENCY_FROM);
 assert.equal(plan.revision,DEPENDENCY_TO);
 assert.deepEqual(plan.from[DEPENDENCY_FROM],DEPENDENCY_PATHS);
 assert.equal(dependencyBootstrapPlan("f".repeat(40)),null);
 for(const candidate of [{schema:1,revision:"e".repeat(40),from:{[DEPENDENCY_FROM]:DEPENDENCY_PATHS}},{schema:1,revision:DEPENDENCY_TO,from:{[DEPENDENCY_FROM]:["package.json"]}},{schema:1,revision:DEPENDENCY_TO,from:{["e".repeat(40)]:DEPENDENCY_PATHS}}])assert.throws(()=>r.validatePlan(candidate),/SCOPE_INVALID/);
 assert.doesNotThrow(()=>r.validatePlan({schema:1,revision:"e".repeat(40),from:{[DEPENDENCY_TO]:["src/utils/test.js"]}}));
});
test("startup applies the exact dependency migration and only confirms after readiness",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-dependency-"));
 const auth=path.join(root,"runner-gitplog-a6350f2","src","sessions","local-session-nova");
 const store=permanentModule("durable").createStateStore(root);
 let head=DEPENDENCY_FROM,installs=0;
 try{
  fs.mkdirSync(auth,{recursive:true});fs.writeFileSync(path.join(auth,"creds.json"),"fixture-auth");
  store.write({schema:1,active:head,previous:null,pending:null});
  const execute=(dir,bin,args)=>{
   if(bin!=="git")return "";
   if(args[0]==="rev-parse")return args[1]==="FETCH_HEAD"?DEPENDENCY_TO:head;
   if(args[0]==="status")return "";
   if(args[0]==="diff")return DEPENDENCY_PATHS.map(p=>"M\0"+p+"\0").join("");
   if(args[0]==="ls-tree")return DEPENDENCY_PATHS.map(p=>"100644 blob "+"a".repeat(40)+"\t"+p+"\0").join("");
   if(args.includes("fetch"))return "";
   if(args.includes("checkout")){head=args.at(-1);return "";}
   throw Error("unexpected git");
  };
  const manager=permanentRelease(root,{execute,ensureStopped(){},verifyAuth(){},verifyPackage(){},prepare({runtimeRevision}){assert.equal(runtimeRevision,head);},upgradeLegacy(){throw Error("unexpected");},installDependency(){assert.equal(head,DEPENDENCY_TO);installs++;}});
  assert.deepEqual(manager.initialize(),{revision:DEPENDENCY_TO,bootstrap:true});
  assert.equal(installs,1);
  assert.deepEqual(store.read().pending,{from:DEPENDENCY_FROM,to:DEPENDENCY_TO});
  manager.confirmBootstrap();
  assert.deepEqual(store.read(),{schema:1,active:DEPENDENCY_TO,previous:DEPENDENCY_FROM,pending:null});
  assert.equal(fs.readFileSync(path.join(auth,"creds.json"),"utf8"),"fixture-auth");
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
