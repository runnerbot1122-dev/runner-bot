"use strict";
// Preparation only: no socket, pairing, or mutation of the current checkout.
const fs=require("node:fs"),path=require("node:path");
const {spawnSync}=require("node:child_process"),{createHash}=require("node:crypto");
const TARGET="da1692033d6dfb0f3e05a81f5b19e2698fadff5f";
const CHECKER="\"use strict\";\nconst assert=require(\"node:assert/strict\"),sdk=require(\"gitplog\");\nasync function check(dir){\n assert.throws(()=>require.resolve(\"@whiskeysockets/baileys\"),{code:\"MODULE_NOT_FOUND\"});\n const {state,saveCreds}=await sdk.useMultiFileAuthState(dir);\n assert.equal(state.creds.registered,true);\n for(const k of [\"noiseKey\",\"signedIdentityKey\",\"signedPreKey\",\"me\"])assert.ok(state.creds[k]);\n await saveCreds();\n const reopened=await sdk.useMultiFileAuthState(dir);\n assert.deepEqual(reopened.state.creds,state.creds);\n}\nif(require.main===module)check(process.argv[2]).catch(()=>{console.error(\"AUTH_COMPATIBILITY_FAILED\");process.exitCode=1;});\nmodule.exports={check};\n";
const REPO="https://github.com/runnerbot1122-dev/runner-bot.git";
function inventory(dir){
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error("AUTH_DIRECTORY_INVALID");
 const entries=fs.readdirSync(dir).sort();
 if(entries.length<1||entries.length>20000||!entries.includes("creds.json"))throw Error("AUTH_INVENTORY_INVALID");
 let total=0;
 return entries.map(name=>{
  if(!/^[a-zA-Z0-9_@.+-]+\.json$/.test(name))throw Error("AUTH_FILENAME_INVALID");
  const file=path.join(dir,name),s=fs.lstatSync(file);
  if(!s.isFile()||s.isSymbolicLink()||s.size<1||s.size>8*1024*1024)throw Error("AUTH_FILE_INVALID");
  total+=s.size;if(total>128*1024*1024)throw Error("AUTH_SIZE_LIMIT");
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
   const b=fs.readFileSync(fd);
   if(b.length!==s.size)throw Error("AUTH_SOURCE_CHANGED");
   return {name,size:s.size,hash:createHash("sha256").update(b).digest("hex")};
  }finally{fs.closeSync(fd);}
 });
}
function copyAuth(source,dest){
 const before=inventory(source);
 fs.mkdirSync(dest,{mode:0o700});
 try{
  for(const item of before){
   const src=path.join(source,item.name),fd=fs.openSync(src,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
   try{
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.size!==item.size)throw Error("AUTH_SOURCE_CHANGED");
    const bytes=fs.readFileSync(fd);
    if(createHash("sha256").update(bytes).digest("hex")!==item.hash)throw Error("AUTH_SOURCE_CHANGED");
    fs.writeFileSync(path.join(dest,item.name),bytes,{mode:0o600,flag:"wx"});
   }finally{fs.closeSync(fd);}
  }
  if(JSON.stringify(inventory(source))!==JSON.stringify(before)||JSON.stringify(inventory(dest))!==JSON.stringify(before))throw Error("AUTH_SOURCE_CHANGED");
  return before.length;
 }catch(e){fs.rmSync(dest,{recursive:true,force:true});throw e;}
}
function run(dir,cmd,args,{timeout=180000,capture=false}={}){
 const env=Object.fromEntries(["PATH","HOME","USER","LANG","LC_ALL","TMPDIR"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 Object.assign(env,{CI:"true",GIT_TERMINAL_PROMPT:"0",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null"});
 const result=spawnSync(cmd,args,{cwd:dir,env,timeout,encoding:"utf8",stdio:capture?["ignore","pipe","ignore"]:["ignore","ignore","ignore"]});
 if(result.status!==0||result.error)throw Error("PREFLIGHT_COMMAND_FAILED");
 return capture?result.stdout.trim():undefined;
}
function main(root=__dirname){
 if(Number(process.versions.node.split(".")[0])<24)throw Error("NODE_24_REQUIRED");
 const old=path.join(root,"runner-candidate-5702786"),auth=path.join(old,"src/sessions/local-session-nova");
 const source=fs.lstatSync(old);if(!source.isDirectory()||source.isSymbolicLink())throw Error("OLD_CHECKOUT_INVALID");
 for(const p of [path.join(old,"src"),path.join(old,"src/sessions"),auth]){
  const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error("AUTH_DIRECTORY_INVALID");
 }
 const stage=fs.mkdtempSync(path.join(root,"runner-gitplog-preflight-"));fs.chmodSync(stage,0o700);
 let temp;
 try{
  run(stage,"git",["init","-q"]);
  run(stage,"git",["-c","core.hooksPath=/dev/null","fetch","--depth=1",REPO,TARGET]);
  if(run(stage,"git",["rev-parse","FETCH_HEAD"],{capture:true})!==TARGET)throw Error("FETCH_MISMATCH");
  run(stage,"git",["-c","core.hooksPath=/dev/null","checkout","--detach",TARGET]);
  run(stage,process.execPath,["scripts/prepare-gitplog-migration.cjs","check-lock","."]);
  run(stage,"npm",["ci","--no-audit","--no-fund"],{timeout:600000});
  run(stage,process.execPath,["scripts/prepare-gitplog-migration.cjs","check-lock","."]);
  run(stage,process.execPath,["scripts/gitplog-auth-roundtrip.cjs"]);
  temp=fs.mkdtempSync(path.join(root,".gitplog-auth-check-"));fs.chmodSync(temp,0o700);
  const copy=path.join(temp,"session");const count=copyAuth(auth,copy);
  const check=path.join(stage,"scripts","gitplog-local-auth-check.cjs");
  fs.writeFileSync(check,CHECKER,{flag:"wx",mode:0o600});
  run(stage,process.execPath,[check,copy]);
  console.log("[GITPLOG] PREFLIGHT_OK files="+count+" sdk=1.1.1; no live connection");
  console.log("[GITPLOG] Original session unchanged; preparation only.");
 }finally{
  if(temp)fs.rmSync(temp,{recursive:true,force:true});
  fs.rmSync(stage,{recursive:true,force:true});
 }
}
if(require.main===module){try{main();}catch(e){console.error("[GITPLOG] PREFLIGHT_FAILED "+(/^[A-Z_]{1,80}$/.test(e.message)?e.message:"VERIFICATION_FAILED"));process.exitCode=1;}}
module.exports={inventory,copyAuth,TARGET};
