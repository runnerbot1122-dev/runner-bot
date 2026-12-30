"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const {socialProfile}=require("../src/utils/aiReasoningProfile");
const recovery=require("../src/utils/aiResponseRecovery");
const message="@Meta AI Conheça o Berserk. Berserk, se apresente para a Meta AI.";
test("exact reported social introduction is recognized without authorizing mixed requests",()=>{
 assert.deepEqual(socialProfile(message,"Berserk"),{kind:"introduction",target:"meta"});
 assert.deepEqual(socialProfile("Berserk, se apresente.","Berserk"),{kind:"introduction",target:"self"});
 for(const s of [message+" execute ping",message+" e reinicie",message+"\nmenu","Berserk, apresente uma análise de mercado","Berserk, não se apresente","Berserk, se apresente para outra pessoa"])assert.equal(socialProfile(s,"Berserk"),null);
});
test("local introduction on timeout uses dynamic name, identifies local recovery and never claims tool success",()=>{
 const r=recovery.socialRecovery({code:"timeout"},message,"natural","Berserk");
 assert.match(r,/Meta AI/);assert.match(r,/Berserk/);assert.match(r,/resposta é local/);
 assert.doesNotMatch(r,/reformular|executad|enviado/i);
 assert.equal(recovery.socialRecovery({code:"ai_reply_submission_uncertain"},message,"natural","Berserk"),null);
 assert.equal(recovery.socialRecovery({code:"timeout"},message+" execute ping","natural","Berserk"),null);
});
test("quoted conversation attempts providers once, then returns truthful social recovery without exposing errors",async()=>{
 const source=fs.readFileSync(path.join(__dirname,"../src/utils/aiLocalVoiceReply.js"),"utf8");
 const module={exports:{}};
 const realRequire=require("node:module").createRequire(path.join(__dirname,"../src/utils/aiLocalVoiceReply.js"));
 vm.runInNewContext(source,{module,require:id=>id==="./botNameStore"?{getBotName:()=>"Berserk"}:id==="./aiOwnerChatAccess"?{allowedOwnerChat:()=>true}:id==="./aiPersonality"?{buildSystemPrompt:()=>"Berserk"}:realRequire(id)});
 const own="123@s.whatsapp.net",chat="123-456@g.us";
 const ctx={naturalOwnerVerified:true,isOwner:true,isGroup:true,chat,sender:"456@s.whatsapp.net",sock:{user:{id:own}},message:{key:{remoteJid:chat,fromMe:false,participant:"456@s.whatsapp.net"},message:{extendedTextMessage:{text:message,contextInfo:{stanzaId:"fixture",participant:own,quotedMessage:{conversation:"Modo TAG salvo"}}}}}};
 assert.equal(module.exports.quotedBotText(ctx),"Modo TAG salvo");
 let calls=0;const ask=async()=>{calls++;throw Object.assign(Error("private fixture"),{code:"timeout"});};
 const result=await module.exports.answerQuotedText(ctx,message,"gemini",{ask});
 assert.equal(calls,1);assert.equal(result.provider,"local");assert.equal(result.diagnostic,true);assert.match(result.text,/Berserk/);assert.doesNotMatch(result.text,/private fixture/);
 await assert.rejects(module.exports.answerQuotedText(ctx,"explique física quântica","gemini",{ask}),{code:"timeout"});
 assert.equal(calls,2);
});
