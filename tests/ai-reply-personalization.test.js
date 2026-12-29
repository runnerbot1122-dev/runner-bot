"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPersonalizer,COOLDOWN}=require("../src/utils/aiReplyPersonalization");
const chat="123-456@g.us",sender="333333333@s.whatsapp.net";
function ctx(overrides={}){
 return {chat,sender,isGroup:true,sessionId:"fixture",sock:{user:{id:"555555555@s.whatsapp.net"}},message:{pushName:"Álvaro Silva",key:{id:"request",remoteJid:chat,participant:sender,fromMe:false}},...overrides};
}
test("occasional group mention targets only the inbound participant and enforces cooldown",()=>{
 let time=100;const decorate=createPersonalizer({now:()=>time,random:()=>0,enabled:()=>true}),c=ctx();
 const text="O erro é temporário.";
 assert.deepEqual(decorate(c,text),{text:"@333333333, "+text,mentions:[sender]});
 assert.deepEqual(decorate(c,text),{text});
 time+=COOLDOWN-1;assert.deepEqual(decorate(c,text),{text});
 time+=1;assert.deepEqual(decorate(c,text),{text:"@333333333, "+text,mentions:[sender]});
});
test("private conversations and LID senders receive only a safe first name",()=>{
 const text="Aqui está a explicação.";
 const decorate=createPersonalizer({random:()=>0,enabled:()=>true});
 const p=ctx({chat:sender,isGroup:false,message:{pushName:"Álvaro Silva",key:{id:"p",remoteJid:sender,fromMe:false}}});
 assert.deepEqual(decorate(p,text),{text:"Álvaro, "+text});
 const lid="123456789@lid",l=ctx({sender:lid,message:{pushName:"Marina Lopes",key:{id:"l",remoteJid:chat,participant:lid,fromMe:false}}});
 assert.deepEqual(decorate(l,text),{text:"Marina, "+text});
});
test("ordinary replies stay unchanged outside probability, on disabled mode and for untrusted contexts",()=>{
 const c=ctx(),text="Resposta normal.";
 assert.deepEqual(createPersonalizer({random:()=>0.9,enabled:()=>true})(c,text),{text});
 assert.deepEqual(createPersonalizer({random:()=>0,enabled:()=>false})(c,text),{text});
 const decorate=createPersonalizer({random:()=>0,enabled:()=>true});
 for(const bad of [{...c,isCommand:true},{...c,isInternal:true},{...c,aiToolCall:true},{...c,sender:"444444444@s.whatsapp.net"},{...c,message:{...c.message,key:{...c.message.key,fromMe:true}}},{...c,message:{...c.message,key:{...c.message.key,remoteJid:"999@g.us"}}}])assert.deepEqual(decorate(bad,text),{text});
 for(const value of ["https://example.org","\x60\x60\x60js\nconsole.log(1)\n\x60\x60\x60","@444444444 resposta","1. Primeiro","Álvaro, resposta"])assert.deepEqual(decorate(c,value),{text:value});
 const privateBad=ctx({chat:sender,isGroup:false,message:{pushName:"@other",key:{id:"p",remoteJid:sender,fromMe:false}}});
 assert.deepEqual(decorate(privateBad,text),{text});
});
test("group replies can use name rather than mention",()=>{
 let i=0;const decorate=createPersonalizer({random:()=>[0,0.9][i++],enabled:()=>true});
 assert.deepEqual(decorate(ctx(),"Resposta."),{text:"Álvaro, Resposta."});
});

test("personalization does not duplicate names already used or force vocatives into short reactions",()=>{
 const decorate=createPersonalizer({random:()=>0,enabled:()=>true}),c=ctx();
 for(const text of ["Opa!","KKKKK","Valeu!","Boa noite!","Entendi, Álvaro.","ALVARO, a resposta é essa.","A resposta é essa, Álvaro."]){
  assert.deepEqual(decorate(c,text),{text},text);
 }
 const text="O erro é temporário.";
 assert.deepEqual(decorate(c,text),{text:"@333333333, "+text,mentions:[sender]});
});
test("whole-word name matching does not suppress personalization on unrelated words",()=>{
 const decorate=createPersonalizer({random:()=>0,enabled:()=>true});
 const c=ctx({message:{...ctx().message,pushName:"Ana Silva"}});
 const text="Analisando o resultado.";
 assert.deepEqual(decorate(c,text),{text:"@333333333, "+text,mentions:[sender]});
});
