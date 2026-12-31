"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {parseInspection,inspectExpression}=require("../src/utils/aiConsoleInspection");
const chat="123@s.whatsapp.net";
function ctx(quoted,extra={}){
    return {chat,sender:chat,isOwner:true,isGroup:false,message:{key:{remoteJid:chat,fromMe:false,id:"one"},message:{extendedTextMessage:{text:"$m.quoted",contextInfo:{quotedMessage:quoted}}}},...extra};
}
test("only exact inspection expressions are recognized",()=>{
    assert.equal(parseInspection("$m.quoted"),"m.quoted");
    assert.equal(parseInspection("$ m.quoted.text"),"m.quoted.text");
    for(const input of ["$m.quoted.foo","$m.quoted; process.exit()","$m.chat()","$nome","$ console.log(1)"])assert.equal(parseInspection(input),null);
});
test("inspection reports safe quoted fields and does not expose media keys",()=>{
    const c=ctx({imageMessage:{caption:"Teste",mediaKey:"secret",directPath:"hidden",url:"hidden"}});
    const result=inspectExpression(c,"m.quoted",{now:()=>5});
    assert.match(result,/Resultado.*0ms/);
    assert.match(result,/imageMessage/);
    assert.match(result,/Teste/);
    assert.doesNotMatch(result,/secret|hidden|mediaKey|directPath/);
    assert.match(inspectExpression(c,"m.quoted.text"),/Teste/);
});
test("blocks non-owner, group, mismatched sender and nonordinary quotes",()=>{
    for(const extra of [{isOwner:false},{isGroup:true},{sender:"456@s.whatsapp.net"}])assert.match(inspectExpression(ctx({conversation:"secret"},extra),"m.quoted"),/dono autenticado/);
    for(const q of [{viewOnceMessage:{message:{imageMessage:{caption:"secret"}}}},{ephemeralMessage:{message:{conversation:"secret"}}},{imageMessage:{viewOnce:true,caption:"secret"}}])assert.match(inspectExpression(ctx(q),"m.quoted"),/mensagem comum/);
});
test("missing quote and unsupported fields fail closed",()=>{
    assert.match(inspectExpression(ctx(undefined),"m.quoted"),/mensagem comum/);
    assert.match(inspectExpression(ctx({conversation:"secret"}),"m.quoted.contextInfo"),/dono autenticado/);
    assert.match(inspectExpression(ctx({conversation:"hi"}),"m.chat"),/123@s\.whatsapp\.net/);
});

test("group inspection accepts only the verified originating owner",()=>{
    const g="123-456@g.us",sender="123@s.whatsapp.net",c=ctx({conversation:"hello"},{chat:g,sender,isGroup:true});
    c.message.key.remoteJid=g;c.message.key.participant=sender;
    assert.match(inspectExpression(c,"m.quoted"),/hello/);
    assert.match(inspectExpression({...c,sender:"456@s.whatsapp.net"},"m.quoted"),/dono autenticado/);
});
