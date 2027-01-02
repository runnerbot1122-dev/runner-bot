"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiNaturalConversation.js"),"utf8");
function fixture({image=false,diagnostic=false,uncertain=false,missing=false,owner=false,text="analise",localQuery=false,unverifiedKey=false,progressive=false,partial=false,toolDelivered=false,quoted=false,quoteSequence=false,group=false,metaHandled=false,identityAnswer=""}={}){
 const deliveries=[],logs=[];let writes=0,localCalls=0,mediaReads=0,commits=0,fresh=false,metaCalls=0;
 const sendText=async(_ctx,payload)=>{
  deliveries.push(payload.text);
  if(uncertain)throw Object.assign(Error("private fixture"),{code:"ai_reply_submission_uncertain"});
  return {key:{id:"sent",fromMe:!unverifiedKey,remoteJid:"123@g.us"}};
 };
 const modules={
  "./aiVerifiedMentions":{selfIdentityAnswer:()=>identityAnswer},
  "./aiMetaConversation":{natural:async()=>{metaCalls++;return metaHandled;}},
  "./aiChatbot":{settings:{},allow:()=>true,createRouter:({answer})=>async ctx=>{await answer(ctx,"gemini");return true;}},
  "./aiConversation":{getMode:()=>null,askConversation:async({deliverResult,freshTopic})=>{fresh=freshTopic===true;const result={text:"resposta local",diagnostic,contextSafe:!diagnostic,toolDelivered};if(await deliverResult(result))commits++;return result;}},
  "./aiProgressiveDelivery":{deliver:async()=>{deliveries.push("texto progressivo");return {ok:!partial,key:{id:"sent",fromMe:true,remoteJid:"123@g.us"}};}},
  "./botNameStore":{getBotName:()=>"bot"},
  "./aiTypingPresence":{withTyping:(_ctx,fn)=>fn()},
  "./aiReplyPersonalization":{personalize:(_ctx,text)=>({text})},
  "./aiTextReplyDelivery":{sendText},
  "./aiMultimodalContext":{context:{begin:()=>{mediaReads++;return {};},complete:()=>{writes++;throw Error("private context fixture");}},isFollowup:()=>false,mediaHistory:()=>[],missingMediaReference:()=>missing},
  "./aiNaturalDeveloper":{createNaturalDeveloper:()=>async()=>false},
  "./aiPortableAgent":{directOwner:()=>owner},
  "./aiTaskLedger":{isTaskStatus:()=>false},
  "./aiClarification":{eligible:()=>false,shouldRoute:()=>false,clarificationStore:{}},
  "./aiExecutionReview":require("../src/utils/aiExecutionReview"),
  "./aiSelfDiagnostics":require("../src/utils/aiSelfDiagnostics"),
  "./aiOperationalMemory":{operationalIntent:()=>false},
  "./aiTaskRecovery":{recognizesResume:()=>false},
  "./aiPlanPreview":{previewIntent:()=>false},
  "./aiCommandDiscovery":{request:()=>false},
  "./aiResultFollowup":{resultFollowup:()=>false},
  "./aiFunctionCalling":{runAgent:async req=>{if(req.quotedSequenceOnly){if(quoteSequence){localCalls++;return {text:"Sequência concluída",diagnostic:true};}return null;}assert.equal(localQuery,true);assert.equal(req.messages.length,0);localCalls++;return {text:"consulta local",diagnostic:true};}},
  "./aiSemanticRouter":require("../src/utils/aiSemanticRouter"),
  "./aiAddressedMedia":{addressedMediaContext:ctx=>ctx},
  "./aiVision":{selectImage:()=>image,analyzeImage:async()=>({text:"análise da imagem"})},
  "./aiAudio":{selectAudio:()=>false},
  "./aiDocument":{selectDocument:()=>false},
  "./aiVideo":{selectVideo:()=>false},
  "./aiTextArtifact":{requestFor:()=>false},
  "./aiRichMenu":{richMenu:{open:async()=>false}},
  "./aiCodeAnswer":{wantsCode:()=>false,recentCode:()=>null},
  "./aiLocalVoiceReply":{quotedBotText:()=>quoted?"Mensagem anterior de erro":"",answerQuotedText:async()=>assert.fail("independent request must ignore the old quote")},
  "./aiRichResponse":{richResponse:async()=>false},
  "./aiResponseRecovery":require("../src/utils/aiResponseRecovery")
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,process:{env:{BOT_AI_PROGRESSIVE_TEXT:progressive?"true":"false"}},require:name=>{if(!Object.hasOwn(modules,name))throw Error("unexpected module "+name);return modules[name];},console:{warn:(...args)=>logs.push(args),error:(...args)=>logs.push(args)}});
 const ctx={text,isGroup:group,isOwner:owner,chat:"123@g.us",sender:"333@s.whatsapp.net",message:{message:{conversation:text}},sock:{sendMessage:()=>assert.fail("unguarded send")}};
 if(identityAnswer)ctx.message.key={remoteJid:ctx.chat,fromMe:false};
 if(quoted)ctx.message.message={extendedTextMessage:{text,contextInfo:{quotedMessage:{conversation:"Mensagem anterior de erro"}}}};
 return {metaCalls:()=>metaCalls,fresh:()=>fresh,run:()=>module.exports.processNaturalMessage(ctx),deliveries,logs,writes:()=>writes,localCalls:()=>localCalls,mediaReads:()=>mediaReads,commits:()=>commits};
}
test("delivered image and ordinary text survive failed context write without duplicate messages",async()=>{
 for(const image of [true,false]){
  const f=fixture({image});
  assert.equal(await f.run(),true);
  assert.deepEqual(f.deliveries,[image?"análise da imagem":"resposta local"]);
  assert.equal(f.writes(),1);
  assert.match(JSON.stringify(f.logs),/history_write_failed/);
  assert.doesNotMatch(JSON.stringify(f.logs),/private context fixture/);
 }
});
test("uncertain diagnostic or missing-media delivery never triggers a second send",async()=>{
 for(const opts of [{diagnostic:true},{missing:true}]){
  const f=fixture({...opts,uncertain:true});
  assert.equal(await f.run(),true);
  assert.equal(f.deliveries.length,1);
  assert.equal(f.writes(),0);
  assert.match(JSON.stringify(f.logs),/submission_uncertain/);
  assert.doesNotMatch(JSON.stringify(f.logs),/private fixture/);
 }
});

test("explicit execution review and provider diagnostics bypass old multimodal context",async()=>{
 for(const text of ["Verifique a última tarefa","Ei Bot, revise a última tarefa","Bot, diagnóstico da IA"]){
  const f=fixture({owner:true,text,localQuery:true,missing:true,image:true});
  assert.equal(await f.run(),true);
  assert.deepEqual(f.deliveries,["consulta local"]);
  assert.equal(f.localCalls(),1);
  assert.equal(f.mediaReads(),0);
  assert.equal(f.writes(),0);
 }
});
test("unverified local diagnostic wording does not gain access to local agent",async()=>{
 const f=fixture({text:"diagnóstico da IA",image:true,owner:false});
 assert.equal(await f.run(),true);
 assert.deepEqual(f.deliveries,["análise da imagem"]);
 assert.equal(f.localCalls(),0);
});

test("natural conversation does not remember unverified or incomplete text submissions",async()=>{
 for(const opts of [{uncertain:true},{unverifiedKey:true},{progressive:true,partial:true},{toolDelivered:true}]){
  const f=fixture(opts);
  assert.equal(await f.run(),true);
  assert.equal(f.commits(),0);
  assert.equal(f.writes(),0);
  assert.equal(f.deliveries.length,opts.toolDelivered?0:1);
 }
 const f=fixture({progressive:true});
 assert.equal(await f.run(),true);
 assert.equal(f.commits(),1);
 assert.equal(f.writes(),1);
 assert.deepEqual(f.deliveries,["texto progressivo"]);
});

test("quoted fresh topic and preference declarations bypass stale quoted errors",async()=>{
 for(const text of ["Mudando de assunto, me explique como funciona a memória humana.","Meu personagem favorito é Patrick Jane."]){
  const f=fixture({text,quoted:true});
  assert.equal(await f.run(),true);assert.equal(f.fresh(),true);
  assert.deepEqual(f.deliveries,["resposta local"]);assert.equal(f.commits(),1);
 }
});
test("verified quoted utility sequence is routed locally before quoted conversational fallback",async()=>{
 const f=fixture({text:"Teste o ping, depois mostre o menu.",quoted:true,quoteSequence:true});
 assert.equal(await f.run(),true);assert.equal(f.localCalls(),1);
 assert.deepEqual(f.deliveries,["Sequência concluída"]);assert.equal(f.commits(),0);
});

test("Meta conversation hook is scoped to owner group messages and does not swallow ordinary turns",async()=>{
 for(const opts of [{},{group:true},{owner:true}]){
  const f=fixture(opts);assert.equal(await f.run(),true);assert.equal(f.metaCalls(),0);assert.deepEqual(f.deliveries,["resposta local"]);
 }
 const ordinary=fixture({owner:true,group:true});assert.equal(await ordinary.run(),true);assert.equal(ordinary.metaCalls(),1);assert.deepEqual(ordinary.deliveries,["resposta local"]);
 const handled=fixture({owner:true,group:true,metaHandled:true});assert.equal(await handled.run(),true);assert.equal(handled.metaCalls(),1);assert.equal(handled.deliveries.length,0);assert.equal(handled.mediaReads(),0);
});

test("verified identity answer skips model generation and old media context",async()=>{
 const f=fixture({group:true,owner:true,identityAnswer:"Sou eu, o bot."});
 assert.equal(await f.run(),true);assert.deepEqual(f.deliveries,["Sou eu, o bot."]);assert.equal(f.commits(),0);assert.equal(f.mediaReads(),0);
});
