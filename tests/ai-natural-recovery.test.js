"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiNaturalConversation.js"),"utf8");
function fixture({image=false,diagnostic=false,uncertain=false,missing=false}={}){
 const deliveries=[],logs=[];let writes=0;
 const sendText=async(_ctx,payload)=>{
  deliveries.push(payload.text);
  if(uncertain)throw Object.assign(Error("private fixture"),{code:"ai_reply_submission_uncertain"});
  return {key:{id:"sent"}};
 };
 const modules={
  "./aiChatbot":{settings:{},allow:()=>true,createRouter:({answer})=>async ctx=>{await answer(ctx,"gemini");return true;}},
  "./aiConversation":{getMode:()=>null,askConversation:async()=>({text:"resposta local",diagnostic,contextSafe:!diagnostic})},
  "./botNameStore":{getBotName:()=>"bot"},
  "./aiTypingPresence":{withTyping:(_ctx,fn)=>fn()},
  "./aiReplyPersonalization":{personalize:(_ctx,text)=>({text})},
  "./aiTextReplyDelivery":{sendText},
  "./aiMultimodalContext":{context:{begin:()=>({}),complete:()=>{writes++;throw Error("private context fixture");}},isFollowup:()=>false,mediaHistory:()=>[],missingMediaReference:()=>missing},
  "./aiNaturalDeveloper":{createNaturalDeveloper:()=>async()=>false},
  "./aiPortableAgent":{directOwner:()=>false},
  "./aiTaskLedger":{isTaskStatus:()=>false},
  "./aiClarification":{eligible:()=>false},
  "./aiAddressedMedia":{addressedMediaContext:ctx=>ctx},
  "./aiVision":{selectImage:()=>image,analyzeImage:async()=>({text:"análise da imagem"})},
  "./aiAudio":{selectAudio:()=>false},
  "./aiDocument":{selectDocument:()=>false},
  "./aiVideo":{selectVideo:()=>false},
  "./aiTextArtifact":{requestFor:()=>false},
  "./aiRichMenu":{richMenu:{open:async()=>false}},
  "./aiCodeAnswer":{wantsCode:()=>false,recentCode:()=>null},
  "./aiLocalVoiceReply":{quotedBotText:()=>""},
  "./aiRichResponse":{richResponse:async()=>false},
  "./aiResponseRecovery":require("../src/utils/aiResponseRecovery")
 };
 const module={exports:{}};
 vm.runInNewContext(source,{module,process:{env:{}},require:name=>{if(!Object.hasOwn(modules,name))throw Error("unexpected module "+name);return modules[name];},console:{warn:(...args)=>logs.push(args),error:(...args)=>logs.push(args)}});
 const ctx={text:"analise",chat:"123@g.us",sender:"333@s.whatsapp.net",message:{message:{conversation:"analise"}},sock:{sendMessage:()=>assert.fail("unguarded send")}};
 return {run:()=>module.exports.processNaturalMessage(ctx),deliveries,logs,writes:()=>writes};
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
