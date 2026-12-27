"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {addressedMediaContext}=require("../src/utils/aiAddressedMedia");
const chat="123-456@g.us",sender="333@s.whatsapp.net";
function ctx(message,text="Ei Nébula!"){
 return {chat,sender,isOwner:true,isGroup:true,naturalOwnerVerified:true,text,message:{key:{id:"fixture",remoteJid:chat,participant:sender,fromMe:false},message}};
}
test("name-only calls analyze direct ordinary images and videos using the configured name",()=>{
 for(const [key,prompt] of [["imageMessage","Analise esta imagem."],["videoMessage","Analise este vídeo."]]){
  const c=ctx({[key]:{caption:"Ei Nébula!"}});
  const result=addressedMediaContext(c,"Nébula");
  assert.equal(result.text,prompt);
  assert.equal(c.text,"Ei Nébula!");
  assert.equal(result.message,c.message);
  assert.equal(addressedMediaContext(c,"Outro"),c);
  for(const bad of [{...c,isOwner:false},{...c,naturalOwnerVerified:false},{...c,isCommand:true},{...c,isInternal:true},{...c,text:"oi"},{...c,text:""}])assert.equal(addressedMediaContext(bad,"Nébula"),bad);
 }
});
test("short name call to quoted media preserves owner and ordinary-media checks",()=>{
 for(const [key,prompt] of [["imageMessage","Analise esta imagem."],["videoMessage","Analise este vídeo."],["audioMessage","Explique este áudio."],["documentMessage","Resuma este PDF."]]){
  const info={participant:sender,stanzaId:"quoted",remoteJid:chat,quotedMessage:{[key]:{}}};
  const c=ctx({extendedTextMessage:{contextInfo:info}});
  assert.equal(addressedMediaContext(c,"Nébula").text,prompt);
  for(const patch of [{participant:"444@s.whatsapp.net"},{remoteJid:"999@g.us"},{expiration:60},{quotedMessage:{viewOnceMessageV2:{message:{[key]:{}}}}},{quotedMessage:{[key]:{viewOnce:true}}}]){
   const bad=ctx({extendedTextMessage:{contextInfo:{...info,...patch}}});
   assert.equal(addressedMediaContext(bad,"Nébula"),bad);
  }
 }
 const bare=ctx({imageMessage:{caption:""}},"");
 assert.equal(addressedMediaContext(bare,"Nébula"),bare);
});
