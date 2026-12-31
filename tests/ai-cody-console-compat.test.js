"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {kind,parseMedia,formatQuoted}=require("../src/utils/aiCodyConsoleCompat");
const {prepare}=require("../src/utils/aiCodyConsoleDelivery");
const chat="123456@g.us",sender="123456789@s.whatsapp.net";
function ctx(text){return {text,isOwner:true,isGroup:true,chat,sender,sessionId:"s",prefix:"7",message:{key:{id:"1",remoteJid:chat,participant:sender,fromMe:false},message:{extendedTextMessage:{contextInfo:{quotedMessage:{extendedTextMessage:{text:"hello",mediaKey:"private"}}}}}}};}
const sticker="$\nconst stickerUrl='https://assets.example.org/s.webp'\nconst audioUrl='https://assets.example.org/a.ogg'\nawait sock.sendMessage(m.chat,{sticker:{url:stickerUrl},stickerAudio:{url:audioUrl,mimetype:'audio/mpeg'}},{quoted:m})";
const card="$ const r=await fetch('https://assets.example.org/a.jpeg'); const thumb=Buffer.from(await r.arrayBuffer()); await sock.sendLocationButtonCard(m.chat,{title:'Online',subtitle:'Choose',text:'Menu',thumbnail:thumb,buttons:[{id:'7menu',text:'Menu'}]})";
test("recognizes compact quote and only exposes quoted message content",()=>{
 assert.equal(kind("$m.quoted"),"cody_quoted");assert.match(formatQuoted(ctx("$m.quoted")),/hello/);assert.doesNotMatch(formatQuoted(ctx("$m.quoted")),/mediaKey|private/);
 assert.throws(()=>formatQuoted({...ctx("$m.quoted"),isOwner:false}),/forbidden/);
});
test("parses the two native media contracts as data",()=>{
 assert.deepEqual(parseMedia(sticker),{operation:"cody_sticker",arguments:{stickerUrl:"https://assets.example.org/s.webp",audioUrl:"https://assets.example.org/a.ogg"}});
 assert.deepEqual(parseMedia(card),{operation:"cody_card",arguments:{title:"Online",subtitle:"Choose",text:"Menu",thumbnailUrl:"https://assets.example.org/a.jpeg",buttons:[{id:"7menu",text:"Menu"}]}});
 for(const s of [sticker.replace("m.chat","'other'"),sticker.replace("audioUrl,mimetype","process.env.TOKEN,mimetype"),sticker+";process.exit()",card.replace("https://assets.example.org","https://127.0.0.1"),card.replace("thumbnail:thumb","thumbnail:process.env.TOKEN")])assert.throws(()=>parseMedia(s));
});
test("prepares only the current chat and preserves the quoted sticker",async()=>{
 const calls=[],c=ctx(sticker);
 c.sock={sendLocationButtonCard:async(...args)=>calls.push(args)};
 const webp=Buffer.from("RIFF0000WEBP"),audio=Buffer.from("OggS00000000");
 const send=await prepare(c,parseMedia(sticker),{getMedia:async u=>u.endsWith(".webp")?webp:audio,encodeClip:async()=>({seconds:1}),sendSticker:async(...a)=>calls.push(a)});
 assert.equal(calls.length,0);await send();assert.equal(calls[0][1],chat);assert.equal(calls[0][2].quoted,c.message);
 const sendCard=await prepare(c,parseMedia(card),{getImage:async()=>Buffer.alloc(4),resize:async()=>Buffer.from([255,216,255,217])});
 await sendCard();assert.equal(calls[1][0],chat);assert.deepEqual(calls[1][1].buttons,[{id:"7menu",text:"Menu"}]);
});

test("opted-in direct CODY media needs no per-session activation and respects wa off",async()=>{
 const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
 const r=createConsoleRouter({enabled:true,autoActivate:true,enableBridge:true,directGroupDelivery:true});
 let seq=0;
 const c=(text,overrides={})=>{const v=ctx(text);v.message.key.id=String(++seq);return {...v,...overrides};};
 // Invalid payload is deliberately used to verify the routing gate without network I/O.
 const invalid="$ await sock.sendLocationButtonCard(m.chat,{})";
 assert.match((await r.handle(c(invalid))).text,/Sintaxe de mídia inválida/);
 assert.deepEqual(await r.handle(c(invalid,{isOwner:false})),{handled:false});
 await r.handle(c("7console wa off"));
 assert.match((await r.handle(c(invalid))).text,/WhatsApp desativado/);
 await r.handle(c("7console wa on"));
 assert.match((await r.handle(c(invalid))).text,/Sintaxe de mídia inválida/);
 const disabled=createConsoleRouter({enabled:true,autoActivate:true,enableBridge:true});
 assert.match((await disabled.handle(c(invalid))).text,/WhatsApp desativado/);
});

test("CODY result shape and quote snapshot keep useful context but omit sensitive binary fields",()=>{
 const {formatResult,quotedSnapshot}=require("../src/utils/aiCodyConsoleCompat");
 const m=ctx("$m.quoted");
 m.message.message.extendedTextMessage.contextInfo.participant="12345@lid";
 m.message.message.extendedTextMessage.contextInfo.stanzaId="quoted-123";
 const snap=quotedSnapshot(m);
 assert.equal(snap.mtype,"extendedTextMessage");
 assert.equal(snap.text,"hello");
 assert.equal(snap.participant,"12345@lid");
 assert.equal(snap.id,"quoted-123");
 assert.equal(snap.message.extendedTextMessage.text,"hello");
 assert.equal(snap.message.extendedTextMessage.mediaKey,undefined);
 assert.match(formatResult({status:"ok"},2),/\*⚉ Result\* _\(2ms\)_/);
 assert.match(formatResult("invalid",1,{error:true}),/\*✘ Error\*/);
});
test("quoted message extraction works for image captions and ephemeral wrappers",()=>{
 const {quotedSnapshot}=require("../src/utils/aiCodyConsoleCompat");
 const m=ctx("$m.quoted");
 m.message.message={ephemeralMessage:{message:{imageMessage:{caption:"ola",contextInfo:{quotedMessage:{imageMessage:{caption:"quoted image",mediaKey:Buffer.from("secret"),jpegThumbnail:Buffer.from("hidden"),mimetype:"image/jpeg"}}}}}}};
 const snap=quotedSnapshot(m);
 assert.equal(snap.mtype,"imageMessage");
 assert.equal(snap.text,"quoted image");
 assert.equal(snap.message.imageMessage.mimetype,"image/jpeg");
 assert.equal(snap.message.imageMessage.mediaKey,undefined);
 assert.doesNotMatch(formatQuoted(m),/secret|hidden/);
});

test("CODY context exposes original quoted fields as direct paths",()=>{
 const {resolveContext,quotedSnapshot,contextSnapshot}=require("../src/utils/aiCodyConsoleCompat");
 const c=ctx("$m.quoted.text");
 c.message.pushName="Sender";
 c.message.message.extendedTextMessage.contextInfo.stanzaId="ABC";
 c.message.message.extendedTextMessage.contextInfo.participant=sender;
 c.message.message.extendedTextMessage.contextInfo.mentionedJid=[sender];
 assert.equal(resolveContext(c),"hello");
 const quoted=quotedSnapshot(c);
 assert.equal(quoted.text,"hello");
 assert.equal(quoted.mtype,"extendedTextMessage");
 assert.equal(quoted.sender,sender);
 assert.equal(quoted.key.id,"ABC");
 assert.equal(quoted.chat,chat);
 assert.deepEqual(quoted.mentionedJid,[sender]);
 assert.equal(quoted.id,"ABC");
 assert.equal(contextSnapshot({...c,text:"$m"}).pushName,"Sender");
 assert.equal(resolveContext({...c,text:"$m.sender"}),sender);
 assert.equal(resolveContext({...c,text:"$m.isGroup"}),true);
 assert.equal(resolveContext({...c,text:"$m.quoted.mtype"}),"extendedTextMessage");
 assert.equal(resolveContext({...c,text:"$m.quoted.key"}).id,"ABC");
});
test("context contract denies arbitrary expressions and non-owner callers",()=>{
 const {resolveContext,kind}=require("../src/utils/aiCodyConsoleCompat");
 const c=ctx("$m.quoted.text");
 for(const text of ["$m.constructor","$m.quoted.__proto__","$m.quoted.download()","$process.env","$m[\"key\"]"])
   assert.equal(kind(text),null);
 assert.throws(()=>resolveContext({...c,isOwner:false}),/forbidden/);
 assert.equal(resolveContext({...c,text:"$m.quoted.sender"}),null);
});

test("CODY context uses received content, not the dollar expression, and handles list/button selection",()=>{
 const {contextSnapshot,resolveContext,kind}=require("../src/utils/aiCodyConsoleCompat");
 const m=ctx("$m.text");
 m.message.message={extendedTextMessage:{text:"$m.text",contextInfo:{mentionedJid:[sender]}}};
 assert.equal(resolveContext(m),"$m.text");
 assert.equal(contextSnapshot(m).body,"$m.text");
 assert.equal(kind("$m.body"),"cody_quoted");
 assert.equal(resolveContext({...m,text:"$m.body"}),"$m.text");
 m.message.message={listResponseMessage:{singleSelectReply:{selectedRowId:"7menu"},contextInfo:{mentionedJid:[sender]}}};
 assert.equal(contextSnapshot(m).text,"7menu");
 assert.deepEqual(contextSnapshot(m).mentionedJid,[sender]);
 m.message.message={buttonsResponseMessage:{selectedButtonId:"7ping"}};
 assert.equal(contextSnapshot(m).text,"7ping");
});
test("CODY context unwraps view-once and preserves the quote sender origin",()=>{
 const {quotedSnapshot,contextSnapshot}=require("../src/utils/aiCodyConsoleCompat");
 const m=ctx("$m.quoted");
 m.message.message={viewOnceMessageV2:{message:{imageMessage:{caption:"view once command",contextInfo:{
  participant:sender,remoteJid:chat,stanzaId:"BAE5123456789012",
  quotedMessage:{conversation:"quoted text"}
 }}}}};
 assert.equal(contextSnapshot(m).mtype,"imageMessage");
 assert.equal(contextSnapshot(m).text,"view once command");
 const q=quotedSnapshot(m);
 assert.equal(q.mtype,"conversation");
 assert.equal(q.text,"quoted text");
 assert.equal(q.key.remoteJid,chat);
 assert.equal(q.sender,sender);
 assert.equal(q.from,sender);
 assert.equal(q.isBaileys,true);
 assert.equal(q.fromMe,false);
});
test("quoted context flags own messages when sender matches the socket identity",()=>{
 const {quotedSnapshot}=require("../src/utils/aiCodyConsoleCompat");
 const m=ctx("$m.quoted");
 m.message.message.extendedTextMessage.contextInfo.participant=sender;
 m.sock={user:{id:sender}};
 assert.equal(quotedSnapshot(m).fromMe,true);
 assert.equal(quotedSnapshot(m).key.fromMe,true);
});

test("CODY context normalizes m.msg, mimetype and nested metadata without exposing media keys",()=>{
 const {kind,resolveContext,contextSnapshot}=require("../src/utils/aiCodyConsoleCompat");
 const c=ctx("$m.msg.caption");
 c.message.message={imageMessage:{caption:"photo caption",mimetype:"image/jpeg",width:640,height:480,mediaKey:Buffer.from("secret"),url:"https://private.invalid"}}; 
 assert.equal(kind("$m.msg.caption"),"cody_quoted");
 assert.equal(resolveContext(c),"photo caption");
 assert.equal(resolveContext({...c,text:"$m.msg.width"}),640);
 assert.equal(resolveContext({...c,text:"$m.mimetype"}),"image/jpeg");
 assert.equal(resolveContext({...c,text:"$m.key.id"}),"1");
 assert.equal(kind("$m.msg.mediaKey"),null);
 assert.throws(()=>resolveContext({...c,text:"$m.msg.mediaKey"}),/invalid_cody_context/);
 assert.equal(contextSnapshot(c).msg.mediaKey,undefined);
 assert.equal(contextSnapshot(c).msg.url,undefined);
 assert.equal(contextSnapshot(c).msg.caption,"photo caption");
});
test("CODY quoted media exposes sanitized m.quoted.msg and nested key and mime",()=>{
 const {kind,resolveContext}=require("../src/utils/aiCodyConsoleCompat");
 const c=ctx("$m.quoted.msg.caption");
 c.message.message.extendedTextMessage.contextInfo.stanzaId="quoted-file";
 c.message.message.extendedTextMessage.contextInfo.quotedMessage={documentMessage:{caption:"attachment",mimetype:"application/pdf",fileName:"notes.pdf",mediaKey:Buffer.from("private")}};
 assert.equal(kind(c.text),"cody_quoted");
 assert.equal(resolveContext(c),"attachment");
 assert.equal(resolveContext({...c,text:"$m.quoted.mimetype"}),"application/pdf");
 assert.equal(resolveContext({...c,text:"$m.quoted.key.id"}),"quoted-file");
 assert.equal(resolveContext({...c,text:"$m.quoted.msg.fileName"}),"notes.pdf");
 assert.equal(kind("$m.quoted.msg.mediaKey"),null);
 assert.throws(()=>resolveContext({...c,text:"$m.quoted.msg.mediaKey"}),/invalid_cody_context/);
});
test("CODY read-only paths reject prototype and executable access",()=>{
 const {kind,resolveContext}=require("../src/utils/aiCodyConsoleCompat");
 const c=ctx("$m.msg");
 for(const path of ["$m.msg.__proto__","$m.key.constructor","$m.quoted.delete","$m.quoted.download","$m.msg.url","$m.msg.mediaKey","$m.msg.toString","$m.quoted.msg.download()"]){
  assert.equal(kind(path),null);
  assert.throws(()=>resolveContext({...c,text:path}),/invalid_cody_context/);
 }
 assert.equal(kind("$m.key.id"),"cody_quoted");
 assert.throws(()=>resolveContext({...c,isOwner:false,text:"$m.key.id"}),/forbidden/);
});

test("quoted context prefers original envelope quote over empty normalized contextInfo",()=>{
 const {quotedSnapshot,contextSnapshot,resolveContext}=require("../src/utils/aiCodyConsoleCompat");
 const m=ctx("$m.quoted.text");
 m.message.message={
  extendedTextMessage:{
   text:"outer command",
   contextInfo:{participant:sender,stanzaId:"outer-quote",quotedMessage:{conversation:"reference"}}
  },
  imageMessage:{caption:"photo",contextInfo:{}}
 };
 assert.equal(quotedSnapshot(m).text,"reference");
 assert.equal(quotedSnapshot(m).id,"outer-quote");
 assert.equal(resolveContext(m),"reference");
 assert.equal(contextSnapshot(m).text,"outer command");
});
test("quoted context prioritizes actual quote over mentions in another fallback envelope",()=>{
 const {quotedSnapshot,contextSnapshot}=require("../src/utils/aiCodyConsoleCompat");
 const m=ctx("$m.quoted");
 m.message.message={
  imageMessage:{caption:"photo",contextInfo:{mentionedJid:[sender]}},
  extendedTextMessage:{text:"outer",contextInfo:{participant:sender,quotedMessage:{extendedTextMessage:{text:"quoted original"}}}}
 };
 assert.equal(quotedSnapshot(m).text,"quoted original");
 assert.equal(quotedSnapshot(m).sender,sender);
 assert.deepEqual(contextSnapshot(m).mentionedJid,[sender]);
});

test("CODY context keeps both quoted identity and mentions from separate envelopes",()=>{
 const {contextSnapshot}=require("../src/utils/aiCodyConsoleCompat");
 const m=ctx("$m");
 m.message.message={
  imageMessage:{caption:"photo",contextInfo:{mentionedJid:[sender,"friend@lid",sender]}},
  extendedTextMessage:{text:"caption",contextInfo:{participant:"author@lid",stanzaId:"Q42",quotedMessage:{conversation:"earlier"}}}
 };
 const snapshot=contextSnapshot(m);
 assert.equal(snapshot.quoted.sender,"author@lid");
 assert.equal(snapshot.quoted.id,"Q42");
 assert.deepEqual(snapshot.mentionedJid,[sender,"friend@lid"]);
});
