"use strict";
// Read-only Altare probe. Upload to the panel root as index.js temporarily.
// Never connects to WhatsApp, imports bot modules or reads credential contents.
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const scope=["package.json","package-lock.json","src","scripts","index.js","pairing-server.js"];
function safePath(value){
 if(typeof value!=="string"||value.length>240||!/^[A-Za-z0-9_./-]+$/.test(value)||value.split("/").some(p=>p===".."||p==="."))return "[path redacted]";
 if(/(?:^|\/)(?:sessions?|storage|node_modules|\.env(?:\..*)?|creds\.json)(?:\/|$)/i.test(value))return "[private runtime path]";
 if(/(?:\d{10,}|[A-Za-z0-9_=-]{32,})/.test(value))return "[path redacted]";
 return value;
}
function inspect(root,{invoke=spawnSync,log=console.log}={}){
 const app=path.join(root,"runner-gitplog-a6350f2"),st=fs.lstatSync(app);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error("CHECKOUT_INVALID");
 const env=Object.fromEntries(["PATH","HOME","LANG","LC_ALL","TMPDIR"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 Object.assign(env,{GIT_OPTIONAL_LOCKS:"0",GIT_TERMINAL_PROMPT:"0",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null"});
 const run=args=>{
  const r=invoke("git",["--no-optional-locks",...args],{cwd:app,env,encoding:"utf8",timeout:30000,maxBuffer:1024*1024,stdio:["ignore","pipe","pipe"]});
  if(r.error||r.status!==0)throw Error("GIT_READ_FAILED");
  return String(r.stdout||"");
 };
 const head=run(["rev-parse","HEAD"]).trim();
 if(!/^[a-f0-9]{40}$/.test(head))throw Error("HEAD_INVALID");
 log("[DIAG] HEAD "+head);
 const entries=run(["status","--porcelain=v1","-z","--untracked-files=normal","--",...scope]).split("\0").filter(Boolean);
 let count=0,blocking=0,printed=0;
 for(let i=0;i<entries.length;i++){
  const item=entries[i],status=item.slice(0,2),file=item.slice(3);
  if(!/^[ MADRCUT?!]{2}$/.test(status)||item[2]!==" ")throw Error("STATUS_INVALID");
  const renamed=/[RC]/.test(status);const old=renamed?entries[++i]:null;
  const allowed=!renamed&&file==="src/config/config.js";
  count++;if(!allowed)blocking++;
  if(printed<40){log("[DIAG] "+JSON.stringify({status,path:safePath(file),...(renamed?{from:safePath(old)}:{}),blocking:!allowed}));printed++;}
 }
 log("[DIAG] TOTAL="+count+" BLOCKING="+blocking+" SHOWN="+printed);
 log("[DIAG] READ_ONLY_COMPLETE; WhatsApp not started.");
 return {head,count,blocking};
}
if(require.main===module){
 try{inspect(__dirname);}catch(e){const code=String(e.code||e.message||"UNKNOWN");console.error("[DIAG] FAILED "+(/^[A-Z0-9_]{1,60}$/.test(code)?code:"CHECK_FAILED"));}
 // Remain idle so the panel does not restart the read-only diagnostic.
 setInterval(()=>{},60000);
}
module.exports={inspect,safePath};
