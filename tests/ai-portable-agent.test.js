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
 let plans=0;const ordinary=fixture(async()=>{plans++;return {answer:"tudo certo",provider:"openrouter"};});
 assert.equal((await ordinary.ask("Como funciona um chatbot?")).text,"conversa normal");assert.equal(plans,0);
 assert.equal((await fixture(async()=>null).ask("Como funciona um chatbot?")).text,"conversa normal");
});
test("ordinary verified text replies can recover the exact quoted bot HTML",()=>{
 const {quotedBotText}=require("../src/utils/aiLocalVoiceReply");
 const c=ctx("melhore este site");c.message.message={extendedTextMessage:{text:c.text,contextInfo:{stanzaId:"code1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"<html>site</html>"}}}};
 assert.equal(quotedBotText(c),"<html>site</html>");c.message.message.extendedTextMessage.contextInfo.remoteJid="999@g.us";assert.equal(quotedBotText(c),"");
});

test("expanded registry supports graphics, palettes, stylized text and casual utilities with native argument validation",async()=>{
 const calls=[],registry=createRegistry({loader:new Map(["caraoucoroa","piada","frase","paleta","grafico","fancy"].map(n=>[n,{category:"member",execute(){}}])),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
 const c=ctx("gera uma paleta e um gráfico");
 assert.deepEqual(registry.list(c).map(x=>x.name),["flip_coin","random_joke","random_phrase","color_palette","bar_chart","style_text"]);
 const steps=[{name:"color_palette",arguments:{colors:["#123ABC"]}},{name:"bar_chart",arguments:{rows:["Jan=10","Fev=20"]}},{name:"style_text",arguments:{style:"bolinha",text:"Olá mundo"}}];
 const agent=createPortableAgent({registry,plan:async()=>({steps})});
 assert.match((await agent({ctx:c,messages:[],provider:"nvidia",declarations:registry.list(c),fallback:()=>assert.fail("no fallback")})).text,/3\/3/);
 assert.deepEqual(calls.map(x=>[x.command,x.args]),[["paleta",["#123ABC"]],["grafico",["Jan=10 | Fev=20"]],["fancy",["bolinha","Olá mundo"]]]);
 for(const bad of [{name:"color_palette",arguments:{colors:["http://example.com"]}},{name:"bar_chart",arguments:{rows:["x=10","x=20"]}},{name:"style_text",arguments:{style:"invalid",text:"x"}}])assert.throws(()=>registry.validateRequest(c,bad));
});
test("explicit sticker request still reaches native registry when media is attached or quoted",async()=>{
 const calls=[],registry=createRegistry({loader:new Map([["fig",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
 const c=ctx("faz uma figurinha");c.message.message={extendedTextMessage:{text:c.text,contextInfo:{stanzaId:"pic",participant:sender,remoteJid:chat,quotedMessage:{imageMessage:{fileLength:100}}}}};
 const agent=createAgent({registry,portablePlan:()=>assert.fail("no model for explicit sticker")});
 const result=await agent({ctx:c,messages:[],provider:"openrouter",fallback:()=>assert.fail("no fallback")});
 assert.equal(result.toolDelivered,true);assert.equal(calls.length,1);assert.equal(calls[0].command,"fig");
 c.message.message.extendedTextMessage.contextInfo.quotedMessage.imageMessage.viewOnce=true;
 const declined=await agent({ctx:c,messages:[],provider:"openrouter",fallback:async()=>({text:"no action"})});
 assert.equal(declined.text,"no action");assert.equal(calls.length,1);
});

test("partial task reports completed, failed and pending receipts even without scalar outputs",async()=>{
 for(const status of ["handled_error","unconfirmed"]){
  const f=fixture(async()=>({steps:[menu,ping,dice]}),async c=>c.command==="ping"?{status,raw:"private-output-fixture"}:{status:"completed"});
  const result=await f.ask("quero que você abra o menu, teste a conexão e jogue um dado");
  assert.equal(result.diagnostic,true);
  assert.match(result.text,/1\/3/);
  assert.match(result.text,/show_menu — concluída/);
  assert.ok(result.text.includes("bot_ping — "+(status==="handled_error"?"falhou":"não confirmada")));
  assert.match(result.text,/roll_dice — pendente/);
  assert.doesNotMatch(result.text,/private-output-fixture/);
  assert.deepEqual(f.calls.map(c=>c.command),["menu","ping"]);
 }
});
test("partial task reports an observed scalar without inventing later outcomes",async()=>{
 const f=fixture(async()=>({steps:[dice,ping,menu]}),async c=>c.command==="dado"?{status:"completed",result:{kind:"die",value:4}}:{status:"unconfirmed"});
 const result=await f.ask("quero jogar um dado, testar a conexão e abrir o menu");
 assert.equal(result.diagnostic,true);
 assert.match(result.text,/roll_dice — concluída \(dado: 4\)/);
 assert.match(result.text,/show_menu — pendente/);
 assert.deepEqual(f.calls.map(c=>c.command),["dado","ping"]);
});

test("native ordered command sequence bypasses all model planning and keeps original scope",async()=>{
 const f=fixture(()=>assert.fail("model planner must not run"));
 const result=await f.ask("Bot Alpha, execute o comando ping e depois mostre o menu e então jogue um dado");
 assert.match(result.text,/3\/3/);
 for(const name of ["bot_ping","show_menu","roll_dice"])assert.ok(result.text.includes(name+" — concluída"));
 assert.equal(result.diagnostic,true);
 assert.deepEqual(f.calls.map(c=>c.command),["ping","menu","dado"]);
 assert.ok(f.calls.every(c=>c.chat===chat&&c.sender===sender&&c.aiToolCall));
});
test("native sequence preflights every step and rejects unavailable commands and duplicates without dispatch",async()=>{
 for(const text of ["execute ping e depois execute reiniciar","execute ping e depois execute botinfo","execute ping e depois execute ping","execute ping e depois execute o comando calc 1+2"]){
  const f=fixture(()=>assert.fail("invalid explicit sequence must not reach planner"));
  assert.match((await f.ask(text)).text,/Nenhum comando foi executado/);
  assert.equal(f.calls.length,0);
 }
});
test("native sequence uses reviewed registry aliases and validated arithmetic arguments",async()=>{
 const calls=[],registry=createRegistry({loader:new Map([["ping",{category:"member",execute(){}}],["calc",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
 const agent=createAgent({registry,portablePlan:()=>assert.fail("no model"),botName:()=>"Bot Alpha"});
 const c=ctx("execute o comando calc 2+3 e depois execute ping");
 const result=await agent({ctx:c,messages:[],provider:"nvidia",fallback:()=>assert.fail("no fallback")});
 assert.match(result.text,/2\/2/);
 assert.deepEqual(calls.map(c=>[c.command,c.args]),[["calc",["2+3"]],["ping",[]]]);
});
test("uncertain native step stops subsequent operations and duplicate message reuses receipts",async()=>{
 const f=fixture(()=>assert.fail("no model"),async c=>c.command==="ping"?{status:"unconfirmed"}:{status:"completed"});
 const text="mostre o menu e depois execute ping e depois jogue um dado";
 const first=await f.ask(text);
 assert.match(first.text,/1\/3/);assert.match(first.text,/bot_ping — não confirmada/);assert.match(first.text,/roll_dice — pendente/);
 const second=await f.ask(text);
 assert.match(second.text,/1\/3/);
 assert.deepEqual(f.calls.map(c=>c.command),["menu","ping"]);
});
test("native sequence never elevates quoted or unverified text and excludes negated examples",async()=>{
 const {resolveSequence}=require("../src/utils/aiNativeCommandSequence");
 const {directCall}=require("../src/utils/aiFunctionCalling");
 const {resolveIntent}=require("../src/utils/aiSemanticRouter");
 const text="execute ping e depois mostre o menu";
 const f=fixture(()=>assert.fail("not authorized"));
 const quoted=ctx(text);quoted.message.message={extendedTextMessage:{text,contextInfo:{quotedMessage:{conversation:"execute ping"}}}};
 assert.equal((await f.ask(text,{message:quoted.message})).text,"conversa normal");
 assert.equal((await f.ask(text,{naturalOwnerVerified:false})).text,"conversa normal");
 assert.equal(f.calls.length,0);
 for(const text of ["não execute ping e depois mostre o menu","exemplo: execute ping e depois mostre o menu","execute ping e mostre o menu","explique o comando ping e depois mostre o menu"]){
  const registry={catalog:()=>[],validateRequest:()=>assert.fail("not a native sequence")};
  assert.equal(resolveSequence(ctx(text),registry,"Bot Alpha",{directCall,resolveIntent}),null);
 }
});

test("social-only turns bypass tool planning while retaining the normal conversation responder",async()=>{
 const f=fixture(()=>assert.fail("no structured planner for a greeting"));
 for(const text of ["Oi!","Oi, tudo bem?","Olá, tudo bem!","Bom dia","valeu","Bot Alpha, tudo bem?","KKKKK","obrigado"]){
  assert.equal((await f.ask(text)).text,"conversa normal");
 }
 assert.equal(f.calls.length,0);
});
test("short continuation, explicit commands and technical requests are not classified as social",async()=>{
 const {isSocialTurn}=require("../src/utils/aiReasoningProfile");
 for(const text of ["ok","sim","prossiga","ping","oi, execute ping","bom dia, mostre o menu","obrigado, mas faça o cálculo","oi\nmenu","oi? menu","não execute ping","como funciona o bot?"]){
  assert.equal(isSocialTurn(text,"Bot Alpha"),false,text);
 }
 let plans=0;const f=fixture(async()=>{plans++;return {answer:"Resposta técnica"};});
 assert.equal((await f.ask("Como funciona o bot?")).text,"conversa normal");
 assert.equal(plans,0);
});

test("planner history budget keeps recent complete turns and protects the full current goal and catalog",async()=>{
 const {MAX_HISTORY_BYTES}=require("../src/utils/aiPlannerContextBudget");
 const prior=Array.from({length:3},(_,i)=>[{role:"user",content:"pedido "+i+" "+("漢".repeat(1300))},{role:"assistant",content:"resposta "+i+" "+("字".repeat(1300))}]).flat();
 const current="Objetivo atual "+ "x".repeat(2100);
 const declarations=[{name:"show_menu",description:"full schema",parameters:{type:"object",properties:{}}}];
 await planWithTextProvider({messages:[{role:"system",content:"protected instructions"},...prior,{role:"user",content:current}],declarations,provider:"gemini"},{ask:async(_p,m)=>{
  const data=JSON.parse(m[1].content);
  assert.deepEqual(data.historico,prior.slice(-2));
  assert.ok(Buffer.byteLength(JSON.stringify(data.historico),"utf8")<=MAX_HISTORY_BYTES);
  assert.equal(data.historico_incompleto,true);
  assert.equal(data.pedido_atual,current);
  assert.deepEqual(data.catalogo,declarations);
  assert.match(m[0].content,/protected instructions/);
  assert.match(m[0].content,/peça esclarecimento/);
  return {text:JSON.stringify({steps:[menu]}),provider:"gemini"};
 }});
});
test("history budget does not split turns or resurrect older history across a malformed gap",()=>{
 const {plannerHistory}=require("../src/utils/aiPlannerContextBudget");
 const old=[{role:"user",content:"old"},{role:"assistant",content:"old answer"}],recent=[{role:"user",content:"new"},{role:"assistant",content:"new answer"}],current={role:"user",content:"current"};
 assert.deepEqual(plannerHistory([...old,...recent,current]),{entries:[...old,...recent],omitted:0});
 assert.deepEqual(plannerHistory([...old,{role:"user",content:"unpaired"},...recent,current]),{entries:recent,omitted:3});
 assert.deepEqual(plannerHistory([...old,{role:"user",content:"oversized"},{role:"assistant",content:"x".repeat(2001)},current]),{entries:[],omitted:4});
});

test("format recovery and argument repair share one correction budget before dispatch",async()=>{
 const valid={name:"calculate",arguments:{expression:"2+3"}},invalid={name:"calculate",arguments:{expression:"bad"}};
 const declarations=[{name:"calculate",parameters:{properties:{expression:{type:"string"}}}}];
 for(const [outputs,expectedCalls] of [
  [["malformed JSON",JSON.stringify({steps:[invalid]})],0],
  [[JSON.stringify({steps:[invalid]}),JSON.stringify({steps:[valid]})],1]
 ]){
  let requests=0,executions=0;
  const registry={
   validateRequest(_ctx,step){if(step.arguments.expression!=="2+3")throw Object.assign(Error("invalid"),{code:"invalid_arguments"});},
   async execute(){executions++;return {status:"completed",result:{kind:"number",value:5}};}
  };
  const planner=req=>planWithTextProvider(req,{ask:async()=>{
   assert.ok(requests<outputs.length,"no third planning request");
   return {text:outputs[requests++],provider:"gemini"};
  }});
  const agent=createPortableAgent({registry,plan:planner,repairPlan:planner});
  const c=ctx("Calcule o resultado de dois mais três");
  const result=await agent({ctx:c,messages:[{role:"user",content:c.text}],provider:"gemini",declarations,fallback:()=>assert.fail("unexpected fallback")});
  assert.equal(requests,2);
  assert.equal(executions,expectedCalls);
  if(expectedCalls===0)assert.match(result.text,/Nenhuma operação foi executada/);
  else assert.equal(result.toolDelivered,true);
 }
});

test("comma-separated explicit transitions use native ordering without model planning",async()=>{
 const h=fixture(()=>assert.fail("no planner"));
 const result=await h.ask("execute ping, depois mostre o menu, então jogue um dado");
 assert.match(result.text,/3\/3/);
 assert.deepEqual(h.calls.map(c=>c.command),["ping","menu","dado"]);
});

test("multi-step completion without scalar values reports receipts rather than assuming delivery",async()=>{
 const h=fixture(async()=>({steps:[menu,ping]}),async()=>({status:"completed"}));
 const result=await h.ask("quero que você abra o menu e teste a conexão");
 assert.match(result.text,/Tarefa concluída: 2\/2/);
 assert.match(result.text,/show_menu — concluída/);
 assert.match(result.text,/bot_ping — concluída/);
 assert.match(result.text,/Conclusões registradas pelo executor/);
 assert.doesNotMatch(result.text,/mensagens acima|recebido|visualizado/);
 assert.equal(result.diagnostic,true);
 assert.deepEqual(h.calls.map(c=>c.command),["menu","ping"]);
});
test("task response composer distinguishes uncertain and blocked outcomes without exposing raw output",()=>{
 const {composeTaskResponse}=require("../src/utils/aiTaskResponseComposer");
 const steps=[dice,ping,menu];
 const receipts=[{name:"roll_dice",status:"completed",result:{kind:"die",value:3}},{name:"bot_ping",status:"unconfirmed",result:{kind:"number",value:123456},raw:"private-fixture"}];
 const uncertain=composeTaskResponse(steps,receipts,{canResume:true});
 assert.match(uncertain,/1\/3/);
 assert.match(uncertain,/dado: 3/);
 assert.match(uncertain,/show_menu — pendente/);
 assert.match(uncertain,/Não vou repeti-la automaticamente/);
 assert.doesNotMatch(uncertain,/123456|private-fixture|retome a tarefa/);
 const blocked=composeTaskResponse(steps,[receipts[0],{name:"bot_ping",status:"blocked"}],{canResume:true});
 assert.match(blocked,/retome a tarefa/);
 assert.match(blocked,/bloqueada antes da execução/);
});


test("adaptive review consumes observed receipts and can continue independent pending work after confirmed failure",async()=>{
 const calls=[],seen=[];
 const registry=createRegistry({loader:new Map([["menu",{category:"menu",execute(){}}],["ping",{category:"member",execute(){}}],["dado",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c.command);return c.command==="ping"?{status:"handled_error"}:{status:"completed"};}});
 const c=ctx("quero abrir o menu, testar a resposta e jogar um dado");
 const agent=createPortableAgent({registry,plan:async()=>({steps:[menu,ping,dice]}),reviewPlan:async req=>{seen.push(req.executionFeedback);return req.executionFeedback.receipts.at(-1).status==="handled_error"?{steps:[dice]}:null;}});
 const result=await agent({ctx:c,messages:[{role:"user",content:c.text}],declarations:registry.list(c),fallback:()=>assert.fail("fallback")});
 assert.deepEqual(calls,["menu","ping","dado"]);assert.equal(seen[1].receipts.at(-1).status,"handled_error");assert.match(result.text,/2\/3/);assert.match(result.text,/reavaliou/);
});
test("adaptive diagnostic cannot replay an attempted tool or continue an uncertain operation",async()=>{
 for(const status of ["completed","unconfirmed"]){
  let calls=0,reviews=0;
  const registry=createRegistry({loader:new Map([["ping",{category:"member",execute(){}}]]),runCommand:async()=>{calls++;return {status};}});
  const c=ctx("quero testar o tempo de resposta");
  const agent=createPortableAgent({registry,plan:async()=>({steps:[ping]}),reviewPlan:async()=>{reviews++;return {steps:[ping]};}});
  await agent({ctx:c,messages:[{role:"user",content:c.text}],declarations:registry.list(c),fallback:()=>assert.fail("fallback")});
  assert.equal(calls,1);assert.equal(reviews,status==="completed"?1:0);
 }
});


test("explicit owner sound-sticker request uses the existing native command without model planning",async()=>{
 const calls=[];
 const registry=createRegistry({loader:new Map([["saudio",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
 const c=ctx("faz uma figurinha com som");
 c.message.message={videoMessage:{caption:c.text,fileLength:100,seconds:10}};
 const agent=createAgent({registry,portablePlan:()=>assert.fail("no model"),botName:()=>"Bot Alpha"});
 const result=await agent({ctx:c,messages:[],provider:"openrouter",fallback:()=>({text:"fallback"})});
 assert.equal(result.toolDelivered,true);assert.equal(calls[0].command,"saudio");
 const denied=ctx("faz uma figurinha com som");denied.message.message={videoMessage:{caption:denied.text,fileLength:100,seconds:10,viewOnce:true}};
 assert.equal((await agent({ctx:denied,messages:[],provider:"openrouter",fallback:()=>({text:"fallback"})})).text,"fallback");assert.equal(calls.length,1);
});
test("sticker conversion only consumes an ordinary same-chat quote and dispatches native command",async()=>{
 const calls=[];
 const registry=createRegistry({loader:new Map([["toimg",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
 const c=ctx("transforma essa figurinha em imagem");
 c.message.message={extendedTextMessage:{text:c.text,contextInfo:{stanzaId:"st",remoteJid:chat,quotedMessage:{stickerMessage:{fileLength:123}}}}};
 const agent=createAgent({registry,portablePlan:()=>assert.fail("no model"),botName:()=>"Bot Alpha"});
 const run=()=>agent({ctx:c,messages:[],provider:"openrouter",fallback:()=>({text:"fallback"})});
 assert.equal((await run()).toolDelivered,true);assert.equal(calls[0].command,"toimg");
 c.message.message.extendedTextMessage.contextInfo.remoteJid="999@g.us";
 assert.equal((await run()).text,"fallback");assert.equal(calls.length,1);
});

test("verified reply to the bot dispatches one independent reviewed command without using quoted instructions",async()=>{
 const calls=[];
 const registry=createRegistry({loader:new Map([["ping",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
 const c=ctx("execute ping");
 c.message.message={extendedTextMessage:{text:c.text,contextInfo:{stanzaId:"previous",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"texto anterior"}}}};
 const agent=createAgent({registry,portablePlan:()=>assert.fail("no model"),botName:()=>"Bot Alpha"});
 const run=()=>agent({ctx:c,messages:[],provider:"openrouter",quotedSequenceOnly:true,fallback:()=>null});
 assert.equal((await run()).toolDelivered,true);assert.equal(calls.length,1);
 c.message.message.extendedTextMessage.contextInfo.participant=sender;
 assert.equal(await run(),null);assert.equal(calls.length,1);
});
test("natural literal queries and native sequence reuse reviewed commands without a model",async()=>{
 const calls=[];
 const registry=createRegistry({loader:new Map(["clima","ddd","imdb","noticias"].map(name=>[name,{category:"member",execute(){}}])),runCommand:async c=>{calls.push([c.command,c.args]);return {status:"completed"};}});
 const c=ctx("Ei Bot Alpha, consulte o clima de Belo Horizonte e depois consulte o DDD 31 e então pesquise Interestelar no IMDb");
 const agent=createAgent({registry,portablePlan:()=>assert.fail("no model"),botName:()=>"Bot Alpha"});
 const result=await agent({ctx:c,messages:[],provider:"openrouter",fallback:()=>assert.fail("no fallback")});
 assert.match(result.text,/3\/3/);assert.deepEqual(calls,[["clima",["Belo Horizonte"]],["ddd",["31"]],["imdb",["Interestelar"]]]);
});

test("explicit sequence reviews confirmed failure and retains only the original remaining operations",async()=>{
 const calls=[],reviews=[];
 const registry=createRegistry({loader:new Map([["ping",{category:"member",execute(){}}],["menu",{category:"menu",execute(){}}]]),runCommand:async c=>{calls.push(c.command);return c.command==="ping"?{status:"handled_error",reason:"timeout"}:{status:"completed"};}});
 const agent=createAgent({registry,portablePlan:()=>assert.fail("no initial planning"),portableReviewPlan:async req=>{reviews.push(req.executionFeedback);return {steps:[menu]};},botName:()=>"Bot Alpha"});
 const c=ctx("execute ping e depois mostre o menu");
 const result=await agent({ctx:c,messages:[],provider:"openrouter",fallback:()=>assert.fail("no fallback")});
 assert.deepEqual(calls,["ping","menu"]);assert.equal(reviews.length,1);assert.equal(reviews[0].receipts[0].reason,"timeout");assert.equal(reviews[0].explicitSequence,true);assert.match(result.text,/1\/2/);
});

test("analysis of fresh public observations uses the actual query targets and cannot dispatch from the final answer",async()=>{
 const calls=[],reviews=[];
 const evidence={temperatureC:25,feelsLikeC:26,humidityPct:70,windKmh:10,minC:20,maxC:28};
 const registry=createRegistry({loader:new Map([["clima",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c.args[0]);const v=c.args[0]==="Belo Horizonte"?25:20;return {status:"completed",result:{kind:"temperature_c",value:v},evidence:{...evidence,temperatureC:v}};}});
 const proposed=[{name:"query_weather",arguments:{city:"Belo Horizonte"}},{name:"query_weather",arguments:{city:"São Paulo"}}];
 const agent=createAgent({registry,portablePlan:async()=>({steps:proposed}),portableReviewPlan:async req=>{reviews.push(req);return {answer:"Belo Horizonte está 5 °C mais quente."};},botName:()=>"Bot Alpha"});
 const c=ctx("Compare as temperaturas de Belo Horizonte e São Paulo e diga qual está mais quente");
 const result=await agent({ctx:c,messages:[{role:"user",content:c.text}],provider:"openrouter",fallback:()=>assert.fail("no fallback")});
 assert.deepEqual(calls,["Belo Horizonte","São Paulo"]);assert.equal(reviews.length,1);assert.deepEqual(reviews[0].declarations,[]);
 assert.equal(reviews[0].executionFeedback.finalOnly,true);assert.deepEqual(reviews[0].executionFeedback.receipts.map(x=>[x.target,x.result.value,x.evidence.humidityPct]),[["Belo Horizonte",25,70],["São Paulo",20,70]]);
 assert.match(result.text,/5 °C mais quente/);assert.match(result.text,/2\/2/);
});
test("expanded planner accepts longer distinct plans without changing default preview schema",async()=>{
 const proposed=Array.from({length:9},(_,i)=>({name:"calculate",arguments:{expression:String(i+1)}}));
 assert.equal(parsePlan(JSON.stringify({steps:proposed})),null);
 assert.deepEqual(parsePlan(JSON.stringify({steps:proposed}),{expanded:true}),{steps:proposed});
 const calls=[];
 const registry=createRegistry({loader:new Map([["calc",{category:"member",execute(){}}]]),runCommand:async c=>{calls.push(c.args[0]);return {status:"completed"};}});
 const agent=createPortableAgent({registry,plan:async()=>({steps:proposed}),reviewPlan:async()=>null});
 const c=ctx("calcule todos os nove valores solicitados");
 const result=await agent({ctx:c,messages:[],provider:"openrouter",declarations:registry.list(c),fallback:()=>assert.fail("no fallback")});
 assert.equal(calls.length,9);assert.match(result.text,/9\/9/);
});
