"use strict";
// Build a fresh, local-only Git fixture for checkout-dependent regression tests.
// Never import real .git, history, remotes, configuration or untracked files.
const fs=require("node:fs");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const {eligible}=require("./ai-project-workspace");
const root=fs.realpathSync(process.argv[2]);
if(!["base","candidate","scoped"].includes(path.basename(root))||path.basename(path.dirname(root))!=="runner-gitplog-candidate"||fs.existsSync(path.join(root,".git")))throw Error("DISPOSABLE_REGRESSION_ROOT_REQUIRED");
const names=[];
function visit(dir,relative=""){
 for(const item of fs.readdirSync(dir,{withFileTypes:true})){
  const name=relative?relative+"/"+item.name:item.name;
  if(item.isSymbolicLink()||item.name.startsWith(".")||["node_modules","sessions","session","storage","config","auth","credentials","secrets","temp_backup"].includes(item.name.toLowerCase()))continue;
  const p=path.join(dir,item.name);
  if(item.isDirectory()){
   if(relative||["src","tests","scripts","figurinha-com-som","docs"].includes(name))visit(p,name);
  }else if(item.isFile()&&eligible(name)){
   if(fs.statSync(p).size>2*1024*1024)throw Error("FIXTURE_FILE_TOO_LARGE");
   names.push(name);
  }
 }
}
visit(root);
names.sort();
if(!names.includes("package.json")||!names.includes("package-lock.json")||!names.includes("src/commands/member/ping.js")||names.length>2500)throw Error("INVALID_FIXTURE_FILES");
const env={PATH:process.env.PATH||"/usr/bin:/bin",LANG:"C",HOME:"/tmp",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",GIT_NO_REPLACE_OBJECTS:"1",GIT_TERMINAL_PROMPT:"0",GIT_AUTHOR_NAME:"Regression Fixture",GIT_AUTHOR_EMAIL:"fixture@example.invalid",GIT_COMMITTER_NAME:"Regression Fixture",GIT_COMMITTER_EMAIL:"fixture@example.invalid"};
function git(args,input){
 return execFileSync("git",["-C",root,"-c","core.hooksPath=/dev/null","-c","commit.gpgsign=false",...args],{env,input,encoding:"utf8",stdio:["pipe","pipe","pipe"],timeout:60000,maxBuffer:8*1024*1024}).trim();
}
git(["init","-q","--object-format=sha1","-b","development"]);
git(["add","--force","--pathspec-from-file=-","--pathspec-file-nul"],names.join("\0")+"\0");
git(["commit","-qm","Synthetic isolated regression snapshot"]);
const tracked=git(["ls-files","-z"]).split("\0").filter(Boolean).sort();
if(JSON.stringify(tracked)!==JSON.stringify(names)||git(["remote"])!=="")throw Error("FIXTURE_TRACKING_MISMATCH");
const sha=git(["rev-parse","HEAD"]);
if(!/^[a-f0-9]{40}$/.test(sha))throw Error("INVALID_FIXTURE_COMMIT");
console.log("SYNTHETIC_REGRESSION_CHECKOUT",JSON.stringify({mode:path.basename(root),files:names.length,commit:sha,realHistory:false,remote:false}));
