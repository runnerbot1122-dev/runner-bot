"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createStateStore,createDurableRelease,validateState}=require("../scripts/altare-durable-release.cjs");
const a="a".repeat(40),b="b".repeat(40),file="src/utils/example.js",plan={schema:1,revision:b,from:{[a]:[file]}};
function fixture({current=a,initial=null,failValidation=false}={}){
 let stored=initial,head=current,stopped=0;const calls=[];
 const store={read:()=>stored,write:s=>{stored=JSON.parse(JSON.stringify(s));calls.push("state:"+s.active+":"+(s.pending?.to||"none"));return stored;}};
 const git=args=>{
  calls.push(args);
  if(args[0]==="rev-parse")return args[1]==="FETCH_HEAD"?b:head;
  if(args[0]==="status")return "";
  if(args[0]==="diff")return "M\0"+file+"\0";
  if(args[0]==="ls-tree")return "100644 blob "+"c".repeat(40)+"\t"+file+"\0";
  if(args.includes("fetch"))return "";
  if(args.includes("checkout")){head=args.at(-1);return "";}
  throw Error("unexpected git call");
 };
 const release=createDurableRelease({store,git,ensureStopped:()=>{stopped++;},validate:({revision})=>{if(failValidation&&revision===b)throw Error("fixture");}});
 return {release,store,calls,get head(){return head;},get stopped(){return stopped;}};
}
test("records pending revision before checkout and commits only after readiness callback",()=>{
 const f=fixture();assert.equal(f.release.initialize(a),a);f.release.apply(plan);
 assert.equal(f.head,b);assert.deepEqual(f.store.read().pending,{from:a,to:b});assert.equal(f.release.readPrevious(),null);
 const pending=f.calls.indexOf("state:"+a+":"+b),checkout=f.calls.findIndex(x=>Array.isArray(x)&&x.includes("checkout"));
 assert.ok(pending>=0&&pending<checkout);
 f.release.writePrevious({current:b,previous:a});
 assert.deepEqual(f.release.readPrevious(),{current:b,previous:a});
 assert.equal(f.store.read().pending,null);
});
test("interrupted checkout restores active revision instead of accepting unknown head",()=>{
 const initial={schema:1,active:a,previous:null,pending:{from:a,to:b}};
 const f=fixture({current:b,initial});assert.equal(f.release.initialize(a),a);assert.equal(f.head,a);assert.equal(f.store.read().pending,null);
 const bad=fixture({current:"d".repeat(40),initial});assert.throws(()=>bad.release.initialize(a),/RECOVERY_UNKNOWN_HEAD/);
});
test("validation failure keeps pending record until previous process is healthy",()=>{
 const f=fixture({failValidation:true});f.release.initialize(a);assert.throws(()=>f.release.apply(plan),/VALIDATION_ROLLED_BACK/);
 assert.equal(f.head,a);assert.ok(f.store.read().pending);f.release.settleRecovered(a);assert.equal(f.store.read().pending,null);
});
test("rollback only uses recorded previous revision, and remains recoverable",()=>{
 const f=fixture();f.release.initialize(a);f.release.apply(plan);f.release.writePrevious({current:b,previous:a});
 assert.throws(()=>f.release.restore("d".repeat(40),b),/ROLLBACK_NOT_APPROVED/);
 f.release.restore(a,b);assert.equal(f.head,a);assert.deepEqual(f.store.read().pending,{from:b,to:a});
 f.release.writePrevious({current:a,previous:b});assert.deepEqual(f.release.readPrevious(),{current:a,previous:b});
});
test("private durable state rejects invalid records and symlinks",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"altare-state-test-"));
 try{
  const store=createStateStore(root),file=path.join(root,".altare-permanent-state.json"),state={schema:1,active:a,previous:null,pending:null};
  assert.equal(store.read(),null);store.write(state);assert.deepEqual(store.read(),state);
  assert.equal(fs.statSync(file).mode&0o777,0o600);assert.throws(()=>validateState({...state,active:"main"}),/STATE_INVALID/);
  fs.unlinkSync(file);fs.symlinkSync("/dev/null",file);assert.throws(()=>store.read(),/STATE_INVALID/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
