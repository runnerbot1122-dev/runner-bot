"use strict";
// CODY-compatible syntax for reviewed live-message operations. General JS stays
// in the existing isolated worker; no host eval or user-controlled method lookup.
const {inspect}=require("node:util");
const {parseModule}=require("meriyah");
const {normalizeRemoteImageUrl}=require("./gitplogPollRemoteAssets");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {performance}=require("node:perf_hooks");
const bad=()=>Error("invalid_cody_syntax");
const own=(o,k)=>Object.hasOwn(o,k);
const member=(n,o,p)=>n?.type==="MemberExpression"&&!n.computed&&!n.optional&&n.object?.type==="Identifier"&&n.object.name===o&&n.property?.name===p;
const call=(n,o,p)=>n?.type==="CallExpression"&&!n.optional&&member(n.callee,o,p);
const unwrap=n=>n?.type==="AwaitExpression"?n.argument:n;
function source(text){return typeof text==="string"&&text[0]==="$"?text.slice(1).trim():null;}
function kind(text){
 const s=source(text);
 if(!s)return null;
 if(/^m\.quoted\s*;?$/.test(s))return "cody_quoted";
 if(s.includes("sock.sendLocationButtonCard")||s.includes("stickerAudio")&&s.includes("sock.sendMessage"))return "cody_media";
 return null;
}
function object(n,read){
 if(n?.type!=="ObjectExpression"||n.properties.length>8)throw bad();
 const o=Object.create(null);
 for(const p of n.properties){
  if(p.type!=="Property"||p.kind!=="init"||p.computed||p.method||p.shorthand)throw bad();
  const k=p.key.type==="Identifier"?p.key.name:p.key.type==="Literal"?p.key.value:null;
  if(typeof k!=="string"||["__proto__","constructor","prototype"].includes(k)||own(o,k))throw bad();
  o[k]=read(p.value);
 }
 return o;
}
function keys(o,k){return o&&typeof o==="object"&&Object.keys(o).length===k.length&&k.every(x=>own(o,x));}
function string(s,max=2048){if(typeof s!=="string"||!s.trim()||Buffer.byteLength(s)>max||/[\u0000-\u0009\u000b-\u001f\u007f]/u.test(s))throw bad();return s;}
function url(s){return normalizeRemoteImageUrl(string(s)).toString();}
function parseMedia(text){
 const s=source(text);
 if(kind(text)!=="cody_media"||Buffer.byteLength(s)>4000)throw bad();
 let ast;try{ast=parseModule(s);}catch{throw bad();}
 if(ast.body.length<1||ast.body.length>4)throw bad();
 const env=new Map();
 function read(n,depth=0){
  if(!n||depth>7)throw bad();
  if(n.type==="Literal"&&typeof n.value==="string")return string(n.value);
  if(n.type==="Identifier"&&env.has(n.name))return env.get(n.name);
  if(n.type==="ArrayExpression"&&n.elements.length<=3)return n.elements.map(v=>read(v,depth+1));
  if(n.type==="ObjectExpression")return object(n,v=>read(v,depth+1));
  throw bad();
 }
 for(const st of ast.body.slice(0,-1)){
  if(st.type!=="VariableDeclaration"||st.kind!=="const"||st.declarations.length!==1)throw bad();
  const {id,init}=st.declarations[0];
  if(id.type!=="Identifier"||env.has(id.name)||["m","sock","Buffer","fetch"].includes(id.name))throw bad();
  const n=unwrap(init);
  if(n?.type==="CallExpression"&&n.callee?.type==="Identifier"&&n.callee.name==="fetch"&&n.arguments.length===1&&!n.optional){
   env.set(id.name,{asset:"response",url:url(read(n.arguments[0]))});continue;
  }
  if(call(n,"Buffer","from")&&n.arguments.length===1){
   const a=unwrap(n.arguments[0]),receiver=a?.callee?.object?.name;
   const prev=env.get(receiver);
   if(!prev||prev.asset!=="response"||!call(a,receiver,"arrayBuffer")||a.arguments.length!==0)throw bad();
   env.set(id.name,{asset:"thumbnail",url:prev.url});continue;
  }
  const value=read(init);
  if(typeof value!=="string")throw bad();
  env.set(id.name,value);
 }
 const last=ast.body.at(-1);
 if(last.type!=="ExpressionStatement")throw bad();
 const n=unwrap(last.expression);
 if(n?.type!=="CallExpression"||n.optional||!member(n.arguments[0],"m","chat"))throw bad();
 if(call(n,"sock","sendLocationButtonCard")&&n.arguments.length===2){
  const a=read(n.arguments[1]);
  if(!keys(a,["title","subtitle","text","thumbnail","buttons"])||a.thumbnail?.asset!=="thumbnail"||!Array.isArray(a.buttons)||a.buttons.length<1||a.buttons.length>3)throw bad();
  const buttons=a.buttons.map(b=>{if(!keys(b,["id","text"]))throw bad();return {id:string(b.id,100),text:string(b.text,50)};});
  if(new Set(buttons.map(b=>b.id)).size!==buttons.length)throw bad();
  return {operation:"cody_card",arguments:{title:string(a.title,100),subtitle:string(a.subtitle,160),text:string(a.text,600),thumbnailUrl:url(a.thumbnail.url),buttons}};
 }
 if(call(n,"sock","sendMessage")&&n.arguments.length===3){
  const o=n.arguments[2];
  if(o?.type!=="ObjectExpression"||o.properties.length!==1)throw bad();
  const p=o.properties[0];
  if(p.type!=="Property"||p.computed||p.key?.name!=="quoted"||p.value?.type!=="Identifier"||p.value.name!=="m")throw bad();
  const a=read(n.arguments[1]);
  if(!keys(a,["sticker","stickerAudio"])||!keys(a.sticker,["url"])||!keys(a.stickerAudio,["url","mimetype"])||!["audio/mpeg","audio/ogg","audio/ogg; codecs=opus"].includes(a.stickerAudio.mimetype))throw bad();
  return {operation:"cody_sticker",arguments:{stickerUrl:url(a.sticker.url),audioUrl:url(a.stickerAudio.url)}};
 }
 throw bad();
}
function formatQuoted(ctx){
 if(!allowedOwnerChat(ctx))throw Error("forbidden");
 const start=performance.now();
 const info=ctx.message?.message?.extendedTextMessage?.contextInfo;
 const q=info?.quotedMessage;
 // Never dump media keys, view-once content or unrelated chat history.
 let value;
 if(typeof q?.conversation==="string")value={mtype:"conversation",text:q.conversation};
 else if(typeof q?.extendedTextMessage?.text==="string")value={mtype:"extendedTextMessage",text:q.extendedTextMessage.text};
 else if(q)value={mtype:Object.keys(q)[0]||"unknown"};
 else value=null;
 if(value&&typeof value.text==="string")value.text=value.text.slice(0,2500);
 const elapsed=Math.round(performance.now()-start);
 return "*Result* _("+elapsed+"ms)_\n\n"+String.fromCharCode(96).repeat(3)+"\n"+inspect(value,{depth:4,colors:false,customInspect:false,getters:false})+"\n"+String.fromCharCode(96).repeat(3);
}
module.exports={kind,parseMedia,formatQuoted};