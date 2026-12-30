"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAudioTest}=require("../src/commands/owner/audioteste");
const chat="10000000001@s.whatsapp.net";
function context(overrides={}){
 return {chat,isOwner:true,isGroup:false,message:{key:{remoteJid:chat,fromMe:false,id:"fixture"}},args:["audio"],prefix:"7",sock:{},replyNYX:async()=>{},...overrides};
}
test("owner-only audio test rejects group, internal calls and nonowner before creating media",async()=>{
 let calls=0;const command=createAudioTest({make:async()=>{calls++;throw Error("unexpected");}});
 for(const ctx of [context({isGroup:true}),context({isOwner:false}),context({isInternal:true}),context({aiToolCall:true})]){
  assert.equal((await command.execute(ctx)).code,"forbidden");
 }
 assert.equal(calls,0);
});
test("explicit private owner test submits audio or document once, without claiming playback",async()=>{
 let time=0;const sent=[];
 const command=createAudioTest({now:()=>time,make:async()=>Buffer.from("OggSfixture"),send:async(_,dest,payload)=>{assert.equal(dest,chat);sent.push(payload);}});
 assert.equal((await command.execute(context())).status,"submitted_unverified");
 assert.equal((await command.execute(context())).code,"busy");
 time+=16000;
 assert.equal((await command.execute(context({args:["documento"]}))).status,"submitted_unverified");
 assert.equal(sent.length,2);assert.equal(sent[0].mimetype,"audio/ogg; codecs=opus");assert.equal(sent[0].ptt,false);assert.equal(sent[1].fileName,"teste-opus.ogg");
});
test("failed delivery is not retried automatically",async()=>{
 let count=0;const command=createAudioTest({make:async()=>Buffer.from("OggSfixture"),send:async()=>{count++;throw Error("transport");}});
 assert.equal((await command.execute(context())).code,"submission_uncertain");assert.equal(count,1);
});
