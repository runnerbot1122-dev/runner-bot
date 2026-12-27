"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {parsePlan,createPortableAgent,planWithTextProvider}=require("../src/utils/aiPortableAgent");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const chat="123@g.us",sender="333@s.whatsapp.net";
function ctx(text){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"portable",prefix:"7",text,sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id:"one",remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}}};}
const menu={name:"show_menu",arguments:{}},ping={name:"bot_ping",arguments:{}},dice={name:"roll_dice",arguments:{}};
function fixture(plan,runner){const calls=[];const registry=createRegistry({loader:new Map([["menu",{category:"menu",execute(){}}],["ping",{category:"member",execute(){}}],["dado",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return runner?runner(c):{status:"completed"};}});const agent=createAgent({registry,portablePlan:plan,botName:()=>"Bot Alpha"});const ask=(text,patch={})=>agent({ctx:{...ctx(text),...patch},messages:[{role:"user",content:text}],provider:"openrouter",fallback:async()=>({text:"conversa normal"})});return {calls,ask};}
test("provider independent planner gets catalog and current request without Gemini tools",async()=>{
 const result=await planWithTextProvider({messages:[{role:"system",content:"persona"},{role:"user",content:"mostre o menu"}],declarations:[{name:"show_menu"}],provider:"openrouter"},{ask:async(p,m,f)=>{assert.equal(p,"openrouter");assert.deepEqual(f,["openrouter","nvidia"]);assert.equal(JSON.parse(m[1].content).pedido_atual,"mostre o menu");return {text:JSON.stringify({steps:[menu]}),provider:p};}});
 assert.deepEqual(result,{steps:[menu],provider:"openrouter"});
});
test("natural multi-command owner request works on non-Gemini provider in original chat",async()=>{
 const f=fixture(async()=>({steps:[menu,ping,dice]}));const result=await f.ask("quero que você abra o menu, teste a conexão e jogue um dado");
 assert.match(result.text,/3\/3/);assert.deepEqual(f.calls.map(c=>c.command),["menu","ping","dado"]);assert.ok(f.calls.every(c=>c.chat===chat&&c.sender===sender&&c.aiToolCall));
});
test("invalid or unavailable final step prevents all earlier dispatch",async()=>{
 for(const bad of [{name:"eval",arguments:{}},{name:"bot_ping",arguments:{chat:"999@g.us"}},menu]){
  const f=fixture(async()=>({steps:[menu,bad]}));assert.match((await f.ask("quero que você abra o menu e faça a outra operação")).text,/Nenhuma operação/);assert.equal(f.calls.length,0);
 }
});
test("uncertain operation stops sequence without duplicate execution or false success",async()=>{
 const f=fixture(async()=>({steps:[menu,ping,dice]}),async c=>c.command==="ping"?{status:"unconfirmed"}:{status:"completed"});assert.match((await f.ask("quero que você abra o menu, teste a conexão e jogue um dado")).text,/1\/3/);assert.deepEqual(f.calls.map(c=>c.command),["menu","ping"]);
});
test("quoted instructions, negated requests and nonowner cannot dispatch through planner",async()=>{
 const f=fixture(async()=>({steps:[menu]}));const text="quero ver o menu";
 const quoted=ctx(text);quoted.message.message={extendedTextMessage:{text,contextInfo:{quotedMessage:{conversation:"execute menu"}}}};
 assert.equal((await f.ask(text,{message:quoted.message})).text,"conversa normal");
 assert.equal((await f.ask("não quero que você abra o menu")).text,"conversa normal");
 assert.equal((await f.ask(text,{naturalOwnerVerified:false})).text,"conversa normal");assert.equal(f.calls.length,0);
});
test("portable plain answer and invalid output preserve conversational fallback",async()=>{
 assert.deepEqual(parsePlan(JSON.stringify({steps:[menu,ping]})),{steps:[menu,ping]});
 assert.equal(parsePlan(JSON.stringify({steps:[menu,menu]})),null);
 assert.equal(parsePlan(JSON.stringify({steps:[{...menu,extra:true}]})),null);
 assert.equal((await fixture(async()=>({answer:"tudo certo",provider:"openrouter"})).ask("oi tudo bem")).text,"tudo certo");
 assert.equal((await fixture(async()=>null).ask("oi tudo bem")).text,"conversa normal");
});
test("ordinary verified text replies can recover the exact quoted bot HTML",()=>{
 const {quotedBotText}=require("../src/utils/aiLocalVoiceReply");
 const c=ctx("melhore este site");c.message.message={extendedTextMessage:{text:c.text,contextInfo:{stanzaId:"code1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"<html>site</html>"}}}};
 assert.equal(quotedBotText(c),"<html>site</html>");c.message.message.extendedTextMessage.contextInfo.remoteJid="999@g.us";assert.equal(quotedBotText(c),"");
});
