"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createBridge,META}=require("../src/utils/aiMetaConversation");
const chat="12345-45678@g.us",sock={user:{id:"111@s.whatsapp.net"}};
const owner={chat,sock,isOwner:true,isGroup:true,prefix:"7",sessionId:"test"};
const incoming=(id,text="Oi Berserk!",participant=META)=>({chat,sock,sessionId:"test",message:{key:{id,remoteJid:chat,participant,fromMe:false},message:{conversation:text}}});
test("Meta bridge is opt-in, scoped, addressed, bounded, and text only",async()=>{
 const calls=[],sent=[];let at=0;
 const b=createBridge({now:()=>at,botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,addressed:c=>c.text.includes("Berserk"),ask:async m=>{calls.push(m);return {text:"Salve, Meta!"};},send:async(c,t)=>sent.push([c.chat,t])});
 assert.equal(await b.handle(incoming("a")),false);
 assert.match(b.control({...owner,isOwner:false},"on"),/exclusivo/);
 assert.match(b.control(owner,"on"),/3 respostas/);
 assert.equal(await b.handle(incoming("a","Oi Berserk","999@bot")),false);
 assert.equal(await b.handle(incoming("b","Oi pessoal")),false);
 assert.equal(await b.handle({...incoming("c"),sessionId:"other"}),false);
 assert.equal(await b.handle(incoming("d")),true);
 assert.equal(await b.handle(incoming("d")),false);
 assert.equal(await b.handle(incoming("e")),true);
 assert.equal(await b.handle(incoming("f")),true);
 assert.equal(await b.handle(incoming("g")),false);
 assert.equal(calls.length,3);assert.equal(sent.length,3);
 assert.ok(calls.every(m=>m.length===2&&m[1].content==="Oi Berserk!"));
 b.control(owner,"on");at=300001;assert.equal(await b.handle(incoming("h")),false);
});
test("off and group policy changes prevent a pending send",async()=>{
 let release,sends=0,mode="tag";
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode}),allowed:c=>c.isOwner===true,permitted:()=>true,addressed:()=>true,ask:()=>new Promise(r=>{release=r;}),send:async()=>{sends++;}});
 b.control(owner,"on");const pending=b.handle(incoming("a"));b.control(owner,"off");release({text:"oi"});await pending;assert.equal(sends,0);
 b.control(owner,"on");mode="off";assert.equal(await b.handle(incoming("b")),false);
});

test("real command runner preserves textual metachat arguments and command accepts legacy numeric toggles",async()=>{
 const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
 const load=(file,modules)=>{
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../",file),"utf8"),{module,require:id=>{if(!Object.hasOwn(modules,id))throw Error("unexpected import "+id);return modules[id];},console});
  return module.exports;
 };
 const replies=[];
 const b=createBridge({config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true});
 const command=load("src/commands/owner/metachat.js",{"../../utils/aiMetaConversation":b});
 command.category="owner";
 const execute=load("src/core/commandRunner.js",{
  "../utils/botEmoji":{getBotEmoji:()=>""},"./loader":new Map([["metachat",command]]),"../utils/checkPermission":{requireOwner:c=>assert.equal(c.isOwner,true),permissionMessage:()=>null},
  "../utils/botLogger":{registrarLog(){}}, "../utils/errorLogger":{registrarErro:()=>assert.fail("unexpected error")},
  "../utils/x9":{status:()=>false},"../utils/logger":{},"../utils/soadm":{},"../config/publicCommands":[],
  "./reactionManager":{applyCommandSuccessReaction:async()=>{},applyCommandErrorReaction:async()=>assert.fail("unexpected error reaction")},
  "../database/securityGroups":{},"../database/rentals":{},"../utils/replyNYX":()=>assert.fail("unexpected reply"),"../database/vipCommands":{isVipCommand:()=>false}
 });
 const run=async arg=>{const ctx={...owner,command:"metachat",args:[arg],reply:async t=>replies.push(t)};await execute(ctx);return ctx.args[0];};
 assert.equal(await run("on"),"on");assert.match(replies.at(-1),/ativa por 5 minutos/);
 await run("status");assert.match(replies.at(-1),/3 respostas restantes/);
 assert.equal(await run("off"),"off");assert.match(replies.at(-1),/desativada/);
 await run("1");assert.match(replies.at(-1),/ativa por 5 minutos/);
 await run("0");assert.match(replies.at(-1),/desativada/);
 await run("ligar");assert.match(replies.at(-1),/ativa por 5 minutos/);
});
test("default platform policy handles @bot without calling the human-only ID normalizer",()=>{
 const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
 const module={exports:{}};let blocked=false,rental=false,restricted=false;
 const modules={"node:crypto":require("node:crypto"),"./aiChatbot":{settings:{get:()=>({mode:"tag"})}},"./aiOwnerChatAccess":{allowedOwnerChat:()=>true},
 "../database/blockRules":{isGroupBlocked:()=>false,listBlockedUsers:()=>blocked?[META]:[],isUserBlocked:()=>assert.fail("human-only normalization")},
 "./groups":{getSetting:()=>false},"./soadm":{status:()=>false},"./mutes":{estaMutado:()=>false},
 "../database/rentals":{getRentalMode:()=>rental,getRental:()=>null},"../database/securityGroups":{isSoDonoEnabled:()=>restricted}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../src/utils/aiMetaConversation.js"),"utf8"),{module,require:id=>{if(!Object.hasOwn(modules,id))throw Error(id);return modules[id];},console});
 assert.match(module.exports.control(owner,"on"),/ativa por 5 minutos/);
 for(const flip of [()=>{blocked=true;},()=>{blocked=false;rental=true;},()=>{rental=false;restricted=true;}]){flip();assert.match(module.exports.control(owner,"on"),/restrições/);}
});

test("alternate platform identity, bot wrapper and live ingress counters are handled without accepting unrelated senders",async()=>{
 const sent=[];
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,addressed:c=>c.text.includes("Berserk"),ask:async()=>({text:"Salve, Meta!"}),send:async(c,t)=>{sent.push(t);return {key:{id:"output",fromMe:true,remoteJid:c.chat}};}});
 b.control(owner,"on");
 const c=incoming("alt");c.message.key.participant="123456789@lid";c.message.key.participantAlt=META;c.message.message={botForwardedMessage:{message:{conversation:"Oi Berserk!"}}};
 b.observe(c,"notify");assert.equal(await b.handle(c),true);
 assert.equal(sent.length,1);assert.match(b.control(owner,"status"),/Meta identificada: 1/);assert.match(b.control(owner,"status"),/envios confirmados: 1/);
 const foreign=incoming("foreign","Oi Berserk!","999@bot");foreign.message.key.participantAlt=META;
 assert.equal(await b.handle(foreign),false);
 const hidden=incoming("hidden");hidden.message.message={botForwardedMessage:{message:{viewOnceMessage:{message:{conversation:"Oi Berserk!"}}}}};
 assert.equal(await b.handle(hidden),false);assert.match(b.control(owner,"status"),/formato_sem_texto/);
 const quote={...owner,message:{message:{extendedTextMessage:{contextInfo:{participant:META,stanzaId:"fixture",quotedMessage:{conversation:"private text"}}}}}};
 const report=b.control(quote,"inspect");assert.match(report,/domínio bot; identificador Meta conhecido: sim/);assert.doesNotMatch(report,/private text|867051314767696/);
});

test("decoded classic Rich text from Gitplog protobuf enters the actual addressed route",async()=>{
 const sdk=require("gitplog"),sent=[],calls=[];
 const mention="111@s.whatsapp.net";
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,ask:async m=>{calls.push(m);return {text:"Salve, Meta!"};},send:async(c,t)=>{sent.push([c.message.key.id,t]);return {key:{id:"output",remoteJid:c.chat,fromMe:true}};}});
 const message={richResponseMessage:{messageType:1,submessages:[{messageType:2,messageText:"Fala Berserk, prazer!"}],contextInfo:{mentionedJid:[mention]}}};
 const c=incoming("rich");c.message.message=sdk.proto.Message.decode(sdk.proto.Message.encode(sdk.proto.Message.fromObject(message)).finish());
 b.control(owner,"on");b.observe(c,"notify");
 assert.equal(await b.handle(c),true);
 assert.deepEqual(sent,[["rich","Salve, Meta!"]]);assert.equal(calls[0][1].content,"Fala Berserk, prazer!");
 assert.match(b.control(owner,"status"),/richResponseMessage>classic_text/);
});
test("owner recovery requires the actual observed unreadable Meta ID and is single use",async()=>{
 const sent=[];
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,ask:async()=>({text:"Prazer!"}),send:async(c,t)=>{sent.push([c.message.key.id,t]);return {key:{id:"output",remoteJid:c.chat,fromMe:true}};}});
 b.control(owner,"on");
 const c=incoming("unreadable");c.message.message={richResponseMessage:{submessages:[]}};
 b.observe(c,"notify");assert.equal(await b.handle(c),false);
 const quote=id=>({...owner,message:{message:{extendedTextMessage:{contextInfo:{participant:META,stanzaId:id,quotedMessage:{conversation:"Fala, se apresente!"}}}}}});
 assert.match(await b.replyQuoted(quote("other")),/Cite uma mensagem/);
 assert.match(await b.replyQuoted({...quote("unreadable"),isOwner:false}),/não autorizada/);
 assert.equal(await b.replyQuoted(quote("unreadable")),null);
 assert.deepEqual(sent,[["unreadable","Prazer!"]]);
 assert.match(await b.replyQuoted(quote("unreadable")),/Cite uma mensagem/);
 const hidden=incoming("hidden2");hidden.message.message={viewOnceMessage:{message:{conversation:"Berserk!"}}};
 assert.equal(await b.handle(hidden),false);
 assert.match(await b.replyQuoted(quote("hidden2")),/Cite uma mensagem/);
});

test("zero-valued protobuf Long metadata is not expiration, actual protection is preserved",()=>{
 const sdk=require("gitplog"),{decodeContent}=require("../src/utils/aiMetaConversation");
 const round=message=>sdk.proto.Message.decode(sdk.proto.Message.encode(sdk.proto.Message.fromObject(message)).finish());
 const plain=round({extendedTextMessage:{text:"Olá Berserk",contextInfo:{expiration:0,ephemeralSettingTimestamp:"0"}}});
 assert.equal(decodeContent(plain).text,"Olá Berserk");
 for(const info of [{expiration:60},{ephemeralSettingTimestamp:"1700000000"}]){
  const protectedMessage=round({extendedTextMessage:{text:"private fixture",contextInfo:info}});
  const parsed=decodeContent(protectedMessage);
  assert.equal(parsed.protected,true);assert.equal(parsed.text,"");assert.match(parsed.shape,/protegido:extendedTextMessage\./);
  assert.doesNotMatch(parsed.shape,/private fixture|1700000000/);
 }
 for(const key of ["ephemeralMessage","viewOnceMessage","viewOnceMessageV2","viewOnceMessageV2Extension","editedMessage","protocolMessage"]){
  const parsed=decodeContent({[key]:{message:{conversation:"private fixture"}}});
  assert.equal(parsed.protected,true);assert.equal(parsed.text,"");assert.equal(parsed.shape,"protegido:"+key);
 }
 assert.equal(decodeContent({extendedTextMessage:{text:"private",contextInfo:{ephemeralSettingTimestamp:{low:0,high:0}}}}).protected,true);
 assert.equal(decodeContent(undefined).shape,"objeto_ausente");
 assert.equal(decodeContent(undefined).missing,true);
});
test("a later protected original invalidates pending quote recovery",async()=>{
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,ask:async()=>assert.fail("protected text must not reach provider"),send:async()=>assert.fail("unexpected send")});
 b.control(owner,"on");
 const c=incoming("same");c.message.message={richResponseMessage:{submessages:[]}};
 assert.equal(await b.handle(c),false);
 c.message.message={ephemeralMessage:{message:{conversation:"private"}}};
 assert.equal(await b.handle(c),false);
 assert.match(b.control(owner,"status"),/protegido:ephemeralMessage/);
 const q={...owner,message:{message:{extendedTextMessage:{contextInfo:{participant:META,stanzaId:"same",quotedMessage:{conversation:"private"}}}}}};
 assert.match(await b.replyQuoted(q),/Cite uma mensagem/);
});

test("metadata-only live Meta event may receive its ordinary content once later",async()=>{
 const sent=[],calls=[];
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,ask:async m=>{calls.push(m);return {text:"Oi Meta!"};},send:async(c,t)=>{sent.push(t);return {key:{id:"out",remoteJid:c.chat,fromMe:true}};}});
 b.control(owner,"on");
 const empty=incoming("late");delete empty.message.message;
 b.observe(empty,"notify");assert.equal(await b.handle(empty),false);
 assert.match(b.control(owner,"status"),/Formato original: objeto_ausente/);
 assert.equal(await b.complete(incoming("unobserved")),false);
 assert.equal(await b.complete({...incoming("late"),sessionId:"other"}),false);
 assert.equal(await b.complete(incoming("late","Oi Berserk","999@bot")),false);
 assert.equal(await b.complete(incoming("late","Oi Berserk")),true);
 assert.equal(await b.complete(incoming("late","Oi Berserk")),false);
 assert.equal(sent.length,1);assert.equal(calls.length,1);
 assert.match(b.control(owner,"status"),/envios confirmados: 1/);
});
test("owner-selected visible quote of an observed metadata-only Meta notification is recoverable",async()=>{
 const sent=[];
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,ask:async()=>({text:"Prazer!"}),send:async(c,t)=>{sent.push(c.message.key.id);return {key:{id:"out",remoteJid:c.chat,fromMe:true}};}});
 b.control(owner,"on");const e=incoming("absent");delete e.message.message;
 assert.equal(await b.handle(e),false);
 const quote={...owner,message:{message:{extendedTextMessage:{contextInfo:{participant:META,stanzaId:"absent",quotedMessage:{conversation:"Oi Berserk!"}}}}}};
 assert.equal(await b.replyQuoted(quote),null);assert.deepEqual(sent,["absent"]);
 assert.match(await b.replyQuoted(quote),/Cite uma mensagem/);
 const blocked=incoming("protected");blocked.message.message={viewOnceMessage:{message:{conversation:"private"}}};
 assert.equal(await b.handle(blocked),false);delete blocked.message.message;assert.equal(await b.handle(blocked),false);
 assert.equal(await b.complete(incoming("protected","Oi Berserk")),false);
});

test("a verified human invitation automatically arms a bounded Meta conversation",async()=>{
 const sent=[];
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,addressed:c=>/berserk/i.test(c.text),ask:async()=>({text:"Oi!"}),send:async(c,t)=>{sent.push(t);return {key:{id:"out",remoteJid:c.chat,fromMe:true}};}});
 const invite={...owner,text:"@867051314767696 converse com o Berserk",message:{message:{extendedTextMessage:{text:"@867051314767696 converse com o Berserk",contextInfo:{mentionedJid:[META]}}}}};
 assert.equal(await b.natural({...invite,isOwner:false}),false);assert.match(b.control(owner,"status"),/desativada/);
 assert.equal(await b.natural({...invite,message:{message:{conversation:invite.text}}}),false);assert.match(b.control(owner,"status"),/desativada/);
 assert.equal(await b.natural(invite),true);assert.match(b.control(owner,"status"),/3 respostas restantes/);
 assert.equal(await b.handle(incoming("auto","Oi Berserk!")),true);
 await b.natural(invite);assert.match(b.control(owner,"status"),/2 respostas restantes/);
 const absent=incoming("missing");delete absent.message.message;assert.equal(await b.handle(absent),false);
 const quote={...owner,text:"responda a Meta AI",message:{message:{extendedTextMessage:{text:"responda a Meta AI",contextInfo:{participant:META,stanzaId:"missing",quotedMessage:{conversation:"Oi!"}}}}}};
 assert.equal(await b.natural(quote),true);assert.equal(sent.length,2);
 assert.equal(await b.natural(quote),false);assert.equal(sent.length,2);
});

test("natural invitations recognize the reported variations and distinguish recipient direction",()=>{
 const {invitationIntent}=require("../src/utils/aiMetaConversation");
 for(const raw of ["@867051314767696 tente conversar com o berserk novamente.","@Meta AI, converse com o Berserk.","@Meta AI tenta falar com Berserk de novo"])assert.equal(invitationIntent(raw,"Berserk"),"to_meta");
 for(const raw of ["fala com a @867051314767696","Berserk, fale com a @Meta AI.","se apresente pra @Meta AI"])assert.equal(invitationIntent(raw,"Berserk"),"to_bot");
 for(const raw of ["@Meta AI pode conversar com Berserk?","@Meta AI não converse com o Berserk","fala com a @Meta AI e execute ping","@Meta AI converse com outro bot","fala com a @Meta AI; reinicie"])assert.equal(invitationIntent(raw,"Berserk"),"");
});
test("owner request directed to bot sends a single native Meta mention without provider or invented context",async()=>{
 const calls=[];
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,ask:async()=>assert.fail("no provider needed for invitation"),invite:async(c,p)=>{calls.push([c.chat,p]);return {key:{id:"out",remoteJid:c.chat,fromMe:true}};}});
 const sender="333333333@s.whatsapp.net";
 const make=(id,text,mentions=[META])=>({...owner,sender,text,message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{extendedTextMessage:{text,contextInfo:{mentionedJid:mentions,participant:sock.user.id,stanzaId:"our",quotedMessage:{conversation:"Oi"}}}}}});
 const first=make("invite","@867051314767696 tente conversar com o berserk novamente.");
 assert.equal(await b.natural(first),true);assert.equal(calls.length,0);
 const direct=make("direct","fala com a @867051314767696");
 assert.equal(await b.natural({...direct,isOwner:false}),false);
 assert.equal(await b.natural(make("spoof","fala com a @867051314767696",[])),false);
 assert.equal(await b.natural(direct),true);
 assert.equal(await b.natural(make("again","fala com a @867051314767696")),true);
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0][1].mentions,[META]);assert.match(calls[0][1].text,/Sou o Berserk/);
 assert.match(b.control(owner,"status"),/2 respostas restantes/);
 assert.match(b.control(owner,"status"),/envios confirmados: 1/);
});

test("plain Meta name supports isolated bot-origin invitation only with verified membership",async()=>{
 const {invitationIntent}=require("../src/utils/aiMetaConversation");
 assert.equal(invitationIntent("Berserk, fale com a Meta AI.","Berserk"),"to_bot_named");
 assert.equal(invitationIntent("Berserk, fale com a Meta AI e execute ping.","Berserk"),"");
 assert.equal(invitationIntent("Berserk, fale com a Meta AI?","Berserk"),"");
 const calls=[],checks=[];
 let membership=false,fail=false,mode="tag";
 const socket={...sock,groupMetadata:async chatId=>{checks.push(chatId);if(fail)throw Error("fixture");return {id:chatId,participants:membership?[{id:META}]:[]};}};
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode}),allowed:c=>c.isOwner===true,permitted:()=>true,addressed:c=>/berserk/i.test(c.text),ask:async()=>assert.fail("no provider needed"),invite:async(c,p)=>{calls.push([c.chat,p]);return {key:{id:"out",remoteJid:c.chat,fromMe:true}};}});
 const raw="Berserk, fale com a Meta AI.";
 const candidate={...owner,sock:socket,text:raw,message:{key:{id:"human",remoteJid:chat,participant:"333333333@s.whatsapp.net",fromMe:false},message:{conversation:raw}}};
 assert.equal(await b.natural({...candidate,isOwner:false}),false);assert.equal(checks.length,0);
 assert.equal(await b.natural(candidate),true);assert.equal(calls.length,0);
 assert.match(b.control(owner,"status"),/aguardando_presenca_meta/);
 fail=true;assert.equal(await b.natural(candidate),true);assert.equal(calls.length,0);
 fail=false;membership=true;
 mode="off";assert.equal(await b.natural(candidate),false);assert.equal(calls.length,0);
 mode="tag";assert.equal(await b.natural(candidate),true);
 assert.equal(await b.natural(candidate),true);assert.equal(calls.length,1);
 assert.deepEqual(calls[0][1].mentions,[META]);assert.match(b.control(owner,"status"),/convite_confirmado/);
 assert.equal(candidate.message.message.conversation.includes("@"),false);
});

test("live Meta presence is scoped to current socket and group and permits an isolated greeting despite missing membership",async()=>{
 let time=0;const calls=[];
 const b=createBridge({now:()=>time,botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,addressed:c=>/berserk/i.test(c.text),metaPresent:async()=>false,ask:async()=>assert.fail("no unread content sent to provider"),invite:async(c,p)=>{calls.push(p);return {key:{id:"out",remoteJid:c.chat,fromMe:true}};}});
 const raw="Berserk, fale com a Meta AI.";
 const candidate={...owner,text:raw,message:{key:{id:"human",remoteJid:chat,participant:"333333333@s.whatsapp.net",fromMe:false},message:{conversation:raw}}};
 const event=incoming("live");delete event.message.message;
 b.observe(event,"append");assert.equal(await b.natural(candidate),true);assert.equal(calls.length,0);
 assert.match(b.control(owner,"status"),/aguardando_presenca_meta/);
 b.observe(event,"notify");assert.equal(await b.handle(event),false);assert.equal(calls.length,1);
 assert.deepEqual(calls[0].mentions,[META]);assert.match(b.control(owner,"status"),/convite_confirmado/);
 assert.equal(await b.handle(event),false);assert.equal(calls.length,1);
 b.participantUpdate(owner,{id:chat,action:"remove",participants:[META]});
 assert.match(b.control(owner,"status"),/desativada/);
 await b.natural(candidate);assert.equal(calls.length,1);
 b.control(owner,"off");
 b.observe(event,"notify");
 const other={...candidate,sock:{...sock}};
 await b.natural(other);assert.equal(calls.length,1);
 b.control(owner,"off");
 time=120001;await b.natural(candidate);assert.equal(calls.length,1);
 b.control(owner,"off");
 b.observe(incoming("foreign","Oi","999@bot"),"notify");await b.natural(candidate);assert.equal(calls.length,1);
});
test("actual visible addressed text takes precedence over a pending greeting and protected content never triggers it",async()=>{
 const calls=[],sent=[];
 const b=createBridge({botName:()=>"Berserk",config:()=>({mode:"tag"}),allowed:c=>c.isOwner===true,permitted:()=>true,addressed:c=>/berserk/i.test(c.text),metaPresent:async()=>false,invite:async()=>calls.push("greeting"),ask:async m=>{calls.push(m[1].content);return {text:"Prazer!"};},send:async(c,t)=>{sent.push(t);return {key:{id:"out",remoteJid:c.chat,fromMe:true}};}});
 const raw="Berserk, fale com a Meta AI.";
 const candidate={...owner,text:raw,message:{key:{id:"human",remoteJid:chat,participant:"333333333@s.whatsapp.net",fromMe:false},message:{conversation:raw}}};
 await b.natural(candidate);
 const hidden=incoming("hidden");hidden.message.message={viewOnceMessage:{message:{conversation:"private"}}};
 b.observe(hidden,"notify");assert.equal(await b.handle(hidden),false);assert.equal(calls.length,0);
 const visible=incoming("visible","Oi Berserk!");b.observe(visible,"notify");assert.equal(await b.handle(visible),true);
 assert.deepEqual(calls,["Oi Berserk!"]);assert.deepEqual(sent,["Prazer!"]);
});
