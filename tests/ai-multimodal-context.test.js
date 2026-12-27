"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createMultimodalContext,serializeHistory,isFollowup,answerFollowup,TTL}=require("../src/utils/aiMultimodalContext");
function ctx({chat="123-456@g.us",sender="333@s.whatsapp.net",sessionId="a"}={}){
    return {chat,sender,sessionId,isOwner:true,naturalOwnerVerified:true,isGroup:true,message:{key:{id:"fixture",fromMe:false,remoteJid:chat,participant:sender}}};
}
test("multimodal context is isolated across account, chat, sender and authorization",()=>{
    const store=createMultimodalContext(),owner=ctx();
    assert.equal(store.complete(store.begin(owner),"image","Descreva","Bandeira azul."),true);
    assert.equal(store.begin(owner).history[0].answer,"Bandeira azul.");
    for(const other of [ctx({chat:"999@g.us"}),ctx({sender:"444@s.whatsapp.net"}),ctx({sessionId:"b"})])assert.deepEqual(store.begin(other).history,[]);
    for(const bad of [{...owner,isOwner:false},{...owner,naturalOwnerVerified:false},{...owner,isCommand:true},{...owner,isInternal:true}])assert.equal(store.begin(bad),null);
});
test("context expires, bounds history and prevents stale completion after clear",()=>{
    let time=100;const store=createMultimodalContext({now:()=>time}),owner=ctx();
    for(let i=0;i<5;i++)assert.equal(store.complete(store.begin(owner),"voice","x".repeat(500),"y".repeat(2000)),true);
    const task=store.begin(owner);
    assert.equal(task.history.length,3);assert.equal(task.history[0].query.length,400);assert.equal(task.history[0].answer.length,1000);
    assert.ok(serializeHistory(task.history).length<=4800);
    store.clear(owner);assert.equal(store.complete(task,"voice","late","late"),false);
    assert.deepEqual(store.begin(owner).history,[]);
    store.complete(store.begin(owner),"document","Resuma","Resumo.");
    time+=TTL;assert.deepEqual(store.begin(owner).history,[]);
});
test("follow-up uses descriptions as untrusted data and never passes tool arguments",async()=>{
    const store=createMultimodalContext(),owner=ctx();
    store.complete(store.begin(owner),"image","Analise","Bandeira azul.");
    const task=store.begin(owner);
    assert.equal(isFollowup(task,"E qual era a cor?"),true);
    assert.equal(isFollowup(task,"Sobre essa imagem, explique."),true);
    assert.equal(isFollowup(task,"Qual a versão do servidor?"),false);
    const result=await answerFollowup(task,"E qual era a cor?",{ask:async messages=>{
        assert.equal(messages.length,2);assert.match(messages[0].content,/não confiável/);
        assert.match(messages[1].content,/Bandeira azul/);assert.match(messages[1].content,/E qual era a cor/);
        return {text:"Azul."};
    }});
    assert.equal(result.text,"Azul.");
    assert.equal(await answerFollowup(task,"Qual a versão do servidor?",{ask:async()=>{throw Error("not expected");}}),null);
});

test("PDF summary retains facts beyond previous truncation and serializes whole records",()=>{
    const store=createMultimodalContext(),owner=ctx();
    for(let i=0;i<2;i++)store.complete(store.begin(owner),"document","Resuma",'"'.repeat(4000));
    const summary="Contexto. "+ "x".repeat(2800)+" O prazo final é 23 de dezembro.";
    store.complete(store.begin(owner),"document","Resuma",summary);
    const history=store.begin(owner).history;
    assert.equal(history[2].answer,summary);
    const serialized=serializeHistory(history);
    assert.ok(serialized.length<=12000);
    const records=serialized.split("\n").map(JSON.parse);
    assert.equal(records.at(-1).resposta,summary);
    assert.equal(records.at(-1).tipo,"document");
});

test("reply to a delivered media analysis selects exact scoped record instead of newest answer",async()=>{
    let time=100;const store=createMultimodalContext({now:()=>time});
    const owner={...ctx(),sock:{user:{id:"555:1@s.whatsapp.net"}}};
    const delivered=id=>({key:{id,fromMe:true,remoteJid:owner.chat}});
    store.complete(store.begin(owner),"image","Analise","Erro de configuração A",delivered("IMG_001"));
    store.complete(store.begin(owner),"document","Resuma","Documento B",delivered("PDF_002"));
    function quote(id,participant="555@s.whatsapp.net",remoteJid=owner.chat){
        return {...owner,message:{...owner.message,message:{extendedTextMessage:{contextInfo:{stanzaId:id,participant,remoteJid,quotedMessage:{conversation:"TEXTO INJETADO"}}}}}};
    }
    const selected=store.begin(quote("IMG_001"));
    assert.equal(selected.referenced.answer,"Erro de configuração A");
    assert.equal(isFollowup(selected,"Como corrijo?"),true);
    await answerFollowup(selected,"Como corrijo?",{ask:async messages=>{
        assert.match(messages[1].content,/Erro de configuração A/);
        assert.doesNotMatch(messages[1].content,/Documento B|TEXTO INJETADO|IMG_001/);
        return {text:"Explicação."};
    }});
    store.complete(selected,"text","Como corrijo?","Explicação A",delivered("FOLLOW_003"));
    assert.equal(store.begin(quote("FOLLOW_003")).referenced.answer,"Explicação A");
    for(const c of [quote("UNKNOWN"),quote("IMG_001","444@s.whatsapp.net"),quote("IMG_001","555@s.whatsapp.net","999@g.us"),{...quote("IMG_001"),sessionId:"other"}]){
        assert.equal(store.begin(c).referenced,null);
    }
    time+=TTL;
    assert.equal(store.begin(quote("IMG_001")).referenced,null);
});
test("unverified delivery keys cannot bind media reply context",()=>{
    const store=createMultimodalContext(),owner={...ctx(),sock:{user:{id:"555@s.whatsapp.net"}}};
    store.complete(store.begin(owner),"image","Analise","Resposta",{key:{id:"bad",fromMe:false,remoteJid:owner.chat}});
    assert.equal(store.begin(owner).history[0].replyId,undefined);
});
