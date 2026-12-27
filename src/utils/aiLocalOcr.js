"use strict";
// Optional local OCR for already authorized, normalized ordinary images.
// No network, shell, temporary file, persistence or automatic language download.
const {spawn}=require("node:child_process");
const MAX_INPUT=1024*1024,MAX_OUTPUT=24000,MAX_HINT=3000;
const fail=code=>Object.assign(Error(code),{code});
function sanitizeOcr(value){
 if(typeof value!=="string"||Buffer.byteLength(value,"utf8")>MAX_OUTPUT)return "";
 const text=value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g," ").trim();
 // Suppress the extra text hint when recognizable credential patterns occur.
 // This does not redact the source image; ordinary image policy still applies.
 if(/\b(?:api[ _-]?key|secret[ _-]?key|password|senha|access[ _-]?token|refresh[ _-]?token|authorization|bearer|private[ _-]?key|seed phrase)\b/i.test(text)||/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/.test(text))return "";
 return text.slice(0,MAX_HINT);
}
function execute(bytes,{timeoutMs=12000}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn("tesseract",["stdin","stdout","-l","por+eng","--psm","11"],{shell:false,env:{PATH:"/usr/local/bin:/usr/bin:/bin",LANG:"C.UTF-8",OMP_THREAD_LIMIT:"1"},stdio:["pipe","pipe","ignore"]});
  let total=0,parts=[],failure=null,finished=false;
  const finish=(error,value)=>{if(finished)return;finished=true;clearTimeout(timer);error?reject(error):resolve(value);};
  const stop=code=>{if(failure)return;failure=fail(code);try{child.kill("SIGKILL");}catch{}};
  const timer=setTimeout(()=>stop("ocr_timeout"),timeoutMs);
  child.stdout.on("data",chunk=>{
   if(failure)return;
   total+=chunk.length;
   if(total>MAX_OUTPUT){stop("ocr_limit");return;}
   parts.push(chunk);
  });
  child.stdin.on("error",()=>stop("ocr_unavailable"));
  child.once("error",()=>finish(fail("ocr_unavailable")));
  child.once("close",code=>finish(failure||(code===0?null:fail("ocr_unavailable")),code===0&&!failure?Buffer.concat(parts,total).toString("utf8"):undefined));
  child.stdin.end(bytes);
 });
}
function createLocalOcr({run=execute}={}){
 let busy=false;
 return async image=>{
  if(!Buffer.isBuffer(image)||image.length<4||image.length>MAX_INPUT||image.subarray(0,3).toString("hex")!=="ffd8ff")throw fail("ocr_format");
  if(busy)throw fail("ocr_busy");
  busy=true;
  try{return sanitizeOcr(await run(image,{timeoutMs:12000}));}
  finally{busy=false;}
 };
}
module.exports={createLocalOcr,scanText:createLocalOcr(),sanitizeOcr,MAX_HINT};
