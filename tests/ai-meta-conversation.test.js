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
