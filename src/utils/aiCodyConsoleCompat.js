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
 if(contextPath(s))return "cody_quoted";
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
const REDACT=/^(?:mediaKey|fileSha256|fileEncSha256|directPath|url|thumbnailDirectPath|jpegThumbnail|thumbnail|password|token|secret|authorization|accessToken|refreshToken|deviceIdentity|messageSecret)$/i;
const MAX_INLINE=3500,MAX_NODES=120,MAX_DEPTH=6;
const TICKS=String.fromCharCode(96).repeat(3);
// Context access stays read-only. Paths are resolved against sanitized snapshots,
// never against the live Baileys socket, prototype chain or arbitrary objects.
const CONTEXT_ROOT=new Set(["quoted","sender","chat","key","isGroup","mentionedJid","pushName","text","body","mtype","fromMe","id","msg","mimetype","isBaileys","participant","from"]);
const FORBIDDEN_PATH=new Set(["__proto__","constructor","prototype","then","toString","valueOf","inspect","download","delete","copyNForward","getQuotedObj","getQuotedMessage"]);
function contextPath(text){
 const expression=String(text||"").trim().replace(/;$/,"").trim();
 if(!/^m(?:\.[A-Za-z_$][A-Za-z0-9_$]*){0,6}$/.test(expression))return null;
 const steps=expression.split(".").slice(1);
 if(steps.length&&!CONTEXT_ROOT.has(steps[0]))return null;
 if(steps.some(part=>FORBIDDEN_PATH.has(part)||REDACT.test(part)))return null;
 return steps;
}
function unwrapContent(message){
 let content=message?.message||message||{};
 for(let i=0;i<6&&content;i++){
  const inner=content.ephemeralMessage?.message||content.viewOnceMessage?.message||content.viewOnceMessageV2?.message||content.viewOnceMessageV2Extension?.message||content.documentWithCaptionMessage?.message||content.editedMessage?.message;
  if(!inner)break;
  content=inner;
 }
 return content;
}
function contentType(content){
 if(!content||typeof content!=="object")return null;
 const types=Object.keys(content).filter(k=>k!=="messageContextInfo"&&k!=="senderKeyDistributionMessage");
 return types[0]||null;
}
function messageContextInfo(message){
 const original=message?.message||{};
 const content=unwrapContent(message);
 const type=contentType(content);
 const core=type?content[type]:null;
 const candidates=[
  core?.contextInfo,original.extendedTextMessage?.contextInfo,original.imageMessage?.contextInfo,
  original.videoMessage?.contextInfo,original.documentMessage?.contextInfo,
  original.audioMessage?.contextInfo,original.stickerMessage?.contextInfo,message?.contextInfo
 ];
 // Some clients deliver an empty contextInfo on the normalized media object
 // while keeping the quoted payload in the original extended-text envelope.
 // Prefer the first actual quote, then the context with mentions.
 return candidates.find(info=>info?.quotedMessage)
  ||candidates.find(info=>Array.isArray(info?.mentionedJid)&&info.mentionedJid.length)
  ||candidates.find(info=>info&&typeof info==="object")
  ||null;
}
function quotedContext(message){
 const info=messageContextInfo(message);
 return info?.quotedMessage?info:null;
}
function messageText(content){
 const type=contentType(content);
 const core=type?content[type]:null;
 if(typeof content?.conversation==="string")return content.conversation;
 if(typeof core==="string")return core;
 if(typeof core?.caption==="string")return core.caption;
 if(typeof core?.text==="string")return core.text;
 if(type==="listResponseMessage"&&typeof core?.singleSelectReply?.selectedRowId==="string")return core.singleSelectReply.selectedRowId;
 if(type==="buttonsResponseMessage"&&typeof core?.selectedButtonId==="string")return core.selectedButtonId;
 for(const field of ["contentText","selectedDisplayText","title"])
  if(typeof core?.[field]==="string")return core[field];
 return "";
}
function safeQuoted(q){
 if(!q||typeof q!=="object")return null;
 let nodes=0;
 const seen=new WeakSet();
 function project(value,depth=0){
  if(value===null||typeof value==="boolean")return value;
  if(typeof value==="number")return Number.isFinite(value)?value:null;
  if(typeof value==="string")return value.length>1200?value.slice(0,1200)+"…":value;
  if(typeof value==="bigint")return value.toString();
  if(Buffer.isBuffer(value)||value instanceof Uint8Array)return "<binary>";
  if(typeof value!=="object")return undefined;
  if(depth>=MAX_DEPTH)return "[Depth limited]";
  if(seen.has(value))return "[Circular]";
  if(nodes++>=MAX_NODES)return "[Output limited]";
  seen.add(value);
  if(Array.isArray(value))return value.slice(0,15).map(x=>project(x,depth+1));
  const out={};
  for(const key of Object.keys(value).slice(0,35)){
   if(REDACT.test(key))continue;
   const descriptor=Object.getOwnPropertyDescriptor(value,key);
   if(!descriptor||!("value" in descriptor))continue;
   const result=project(descriptor.value,depth+1);
   if(result!==undefined)out[key]=result;
  }
  return out;
 }
 return project(q);
}
function quotedSnapshot(ctx){
 if(!allowedOwnerChat(ctx))throw Error("forbidden");
 const info=quotedContext(ctx.message);
 if(!info?.quotedMessage)return null;
 const q=unwrapContent(info.quotedMessage);
 const mtype=contentType(q)||"unknown";
 const raw=q[mtype];
 const core=raw&&typeof raw==="object"?raw:{};
 const rawText=messageText(q);
 const sender=typeof info.participant==="string"?info.participant:null;
 const chat=typeof info.remoteJid==="string"?info.remoteJid:ctx.chat;
 const id=typeof info.stanzaId==="string"?info.stanzaId:null;
 const ownId=typeof ctx.sock?.user?.id==="string"?ctx.sock.user.id:null;
 const fromMe=!!(sender&&ownId&&sender.split(":")[0]===ownId.split(":")[0]&&sender.split("@").at(-1)===ownId.split("@").at(-1));
 const key={remoteJid:chat,participant:sender,fromMe,id};
 const mentionedJid=Array.isArray(info.mentionedJid)?info.mentionedJid.filter(x=>typeof x==="string").slice(0,50):[];
 const data=safeQuoted(core);
 const msg=data&&typeof data==="object"&&!Array.isArray(data)?data:typeof raw==="string"?{text:raw.slice(0,1200)}:{};
 const mimetype=typeof core.mimetype==="string"?core.mimetype:null;
 const out={
  ...msg,mtype,text:rawText.slice(0,1200),body:rawText.slice(0,1200),
  msg,mimetype,message:safeQuoted(q),
  key,id,chat,sender,from:chat.endsWith("@g.us")?sender:chat,participant:sender,fromMe,
  isBaileys:typeof id==="string"&&id.startsWith("BAE5")&&id.length===16,
  mentionedJid
 };
 return out;
}
function contextSnapshot(ctx){
 if(!allowedOwnerChat(ctx))throw Error("forbidden");
 const msg=ctx.message||{},key=msg.key||{};
 const content=unwrapContent(msg),type=contentType(content);
 const core=type?content[type]:null;
 const body=messageText(content);
 const sanitized=safeQuoted(core);
 const normalized=typeof core==="string"?{text:core.slice(0,1200)}:sanitized&&typeof sanitized==="object"&&!Array.isArray(sanitized)?sanitized:{};
 const mimetype=typeof core?.mimetype==="string"?core.mimetype:null;
 const info=messageContextInfo(msg);
 // Quote metadata and current-message mentions may reside in different envelopes.
 // Keep the quote's participant/stanzaId without discarding current-message mentions.
 const original=msg.message||{};
 const mentionSources=[
  unwrapContent(msg)?.[type]?.contextInfo,original.extendedTextMessage?.contextInfo,
  original.imageMessage?.contextInfo,original.videoMessage?.contextInfo,
  original.documentMessage?.contextInfo,original.audioMessage?.contextInfo,
  original.stickerMessage?.contextInfo,info,msg.contextInfo
 ];
 const mentionedJid=[...new Set(mentionSources.flatMap(x=>Array.isArray(x?.mentionedJid)?x.mentionedJid:[]).filter(x=>typeof x==="string"))].slice(0,50);
 return {
  id:key.id||null,chat:ctx.chat,sender:ctx.sender,isGroup:ctx.isGroup===true,
  fromMe:key.fromMe===true,from:key.remoteJid||ctx.chat,participant:typeof key.participant==="string"?key.participant:null,
  isBaileys:typeof key.id==="string"&&key.id.startsWith("BAE5")&&key.id.length===16,
  pushName:typeof msg.pushName==="string"?msg.pushName:"",
  mtype:type,text:body.slice(0,1200),body:body.slice(0,1200),
  msg:normalized,mimetype,
  key:{id:key.id||null,remoteJid:key.remoteJid||ctx.chat,fromMe:key.fromMe===true,...(typeof key.participant==="string"?{participant:key.participant}:{})},
  mentionedJid,quoted:quotedSnapshot(ctx)
 };
}
function resolveContext(ctx){
 const source=typeof ctx.text==="string"?ctx.text.slice(1):"";
 const steps=contextPath(source);
 if(!steps)throw Error("invalid_cody_context");
 const snapshot=contextSnapshot(ctx);
 let value=snapshot;
 for(const step of steps)value=value==null?undefined:Object.hasOwn(Object(value),step)?value[step]:undefined;
 return value===undefined?null:value;
}
function formatResult(value,ms=0,{error=false}={}){
 const title=error?"*✘ Error*":"*⚉ Result*";
 const duration=Number.isFinite(ms)&&ms>=0?Math.round(ms):0;
 const rendered=typeof value==="string"?value:inspect(value,{depth:6,colors:false,maxArrayLength:25,customInspect:false,getters:false});
 const output=rendered.length>MAX_INLINE?rendered.slice(0,MAX_INLINE)+"\n[Output truncated]":rendered;
 return title+" _("+duration+"ms)_\n"+TICKS+"\n"+output+"\n"+TICKS;
}
function formatQuoted(ctx){
 const start=performance.now();
 const value=resolveContext(ctx);
 return formatResult(value,performance.now()-start);
}
module.exports={kind,parseMedia,formatQuoted,formatResult,quotedSnapshot,contextSnapshot,resolveContext,safeQuoted};