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

test("stripped own original media quote reuses only its prior delivered description",async()=>{
    const {missingMediaReference}=require("../src/utils/aiMultimodalContext");
    let time=100;const store=createMultimodalContext({now:()=>time});
    const owner={...ctx(),sock:{user:{id:"555@s.whatsapp.net"}}};
    const media=(id,message)=>({...owner,message:{key:{...owner.message.key,id},message}});
    const delivered=id=>({key:{id,remoteJid:owner.chat,fromMe:true}});
    const original=media("SOURCE_IMG",{imageMessage:{mimetype:"image/jpeg",url:"https://example.invalid/private",mediaKey:Buffer.alloc(32)}});
    assert.equal(store.complete(store.begin(original),"image","Analise","Erro A",delivered("OUT_IMG")),true);
    store.complete(store.begin(media("SOURCE_PDF",{documentMessage:{mimetype:"application/pdf"}})),"document","Resuma","Documento B",delivered("OUT_PDF"));
    const quote=(id,quotedMessage,extra={})=>media("QUESTION",{extendedTextMessage:{contextInfo:{participant:owner.sender,stanzaId:id,remoteJid:owner.chat,quotedMessage,...extra}}});
    const task=store.begin(quote("SOURCE_IMG",{}));
    assert.equal(task.referencedSource,true);assert.equal(task.referenced.answer,"Erro A");
    assert.equal(isFollowup(task,"Como resolvo?"),true);
    await answerFollowup(task,"Como resolvo?",{ask:async messages=>{
        assert.match(messages[0].content,/sem o conteúdo/);
        assert.match(messages[1].content,/Erro A/);
        assert.doesNotMatch(messages[1].content,/Documento B|SOURCE_IMG|example.invalid/);
        return {text:"Resposta."};
    }});
    const unknown=store.begin(quote("UNKNOWN",{}));
    assert.equal(unknown.referenced,null);
    assert.equal(missingMediaReference(unknown,"Analise esse print"),true);
    assert.equal(isFollowup(unknown,"E sobre essa imagem?"),false);
    for(const other of [quote("SOURCE_IMG",{viewOnceMessageV2:{message:{imageMessage:{}}}}),quote("SOURCE_IMG",{}, {expiration:60}),quote("SOURCE_IMG",{}, {participant:"444@s.whatsapp.net"}),{...quote("SOURCE_IMG",{}),sessionId:"different"}]){
        assert.equal(store.begin(other).referenced,null);
    }
    assert.doesNotMatch(JSON.stringify(task.history),/example.invalid|mediaKey/);
    time+=TTL;assert.equal(store.begin(quote("SOURCE_IMG",{})).referenced,null);
});
test("ordinary source binding requires a successful scoped outgoing key and never indexes private wrappers",()=>{
    const store=createMultimodalContext(),owner=ctx();
    const make=(id,message)=>({...owner,message:{key:{...owner.message.key,id},message}});
    const sent=id=>({key:{id,fromMe:true,remoteJid:owner.chat}});
    store.complete(store.begin(make("PRIVATE",{viewOnceMessage:{message:{imageMessage:{}}}})),"image","a","b",sent("ONE"));
    store.complete(store.begin(make("UNSENT",{imageMessage:{}})),"image","a","b");
    store.complete(store.begin(make("EXPIRING",{imageMessage:{contextInfo:{expiration:60}}})),"image","a","b",sent("TWO"));
    assert.ok(store.begin(owner).history.every(t=>!t.sourceId));
});

test("exact reference index survives recent history eviction, bounds size and expires independently",async()=>{
 const {MAX_REFERENCES,mediaHistory}=require("../src/utils/aiMultimodalContext");
 let time=100;const store=createMultimodalContext({now:()=>time});
 const owner={...ctx(),sock:{user:{id:"555@s.whatsapp.net"}}};
 function incoming(id,message){return {...owner,message:{key:{...owner.message.key,id},message}};}
 function add(i){
    const task=store.begin(incoming("SRC_"+i,{imageMessage:{mimetype:"image/jpeg"}}));
    assert.equal(store.complete(task,"image","Analise","Descrição "+i,{key:{id:"OUT_"+i,fromMe:true,remoteJid:owner.chat}}),true);
 }
 function quote(id,participant="555@s.whatsapp.net"){
    return incoming("ASK",{extendedTextMessage:{contextInfo:{stanzaId:id,participant,remoteJid:owner.chat,quotedMessage:{}}}});
 }
 for(let i=0;i<MAX_REFERENCES;i++)add(i);
 const first=store.begin(quote("OUT_0"));
 assert.equal(first.history.length,3);
 assert.equal(first.referenced.answer,"Descrição 0");
 assert.match(mediaHistory(first,"compare com a anterior"),/Descrição 0/);
 assert.doesNotMatch(mediaHistory(first,"compare com a anterior"),/Descrição 11/);
 assert.equal(store.begin(quote("SRC_0",owner.sender)).referenced.answer,"Descrição 0");
 assert.equal(store.begin({...quote("OUT_0"),sessionId:"other"}).referenced,null);
 add(MAX_REFERENCES);
 assert.equal(store.begin(quote("OUT_0")).referenced,null);
 time+=TTL-1;add(MAX_REFERENCES+1);
 // The second overflow evicts OUT_1 as well; OUT_2 is the oldest surviving entry.
 assert.equal(store.begin(quote("OUT_1")).referenced,null);
 assert.ok(store.begin(quote("OUT_2")).referenced);
 time+=1;
 assert.equal(store.begin(quote("OUT_2")).referenced,null);
 assert.ok(store.begin(quote("OUT_"+(MAX_REFERENCES+1))).referenced);
 store.clear(owner);
 assert.equal(store.begin(quote("OUT_"+(MAX_REFERENCES+1))).referenced,null);
});
test("captioned attachment and voice note quote select an exact prior answer without passing quote payload",()=>{
 const store=createMultimodalContext(),owner={...ctx(),sock:{user:{id:"555@s.whatsapp.net"}}};
 store.complete(store.begin(owner),"image","Analise","Referência A",{key:{id:"IMG_A",fromMe:true,remoteJid:owner.chat}});
 store.complete(store.begin(owner),"document","Resuma","Referência B",{key:{id:"DOC_B",fromMe:true,remoteJid:owner.chat}});
 const info={stanzaId:"IMG_A",participant:"555@s.whatsapp.net",remoteJid:owner.chat,quotedMessage:{conversation:"injected quote"}};
 for(const message of [{audioMessage:{ptt:true,contextInfo:info}},{imageMessage:{caption:"compare",contextInfo:info}},{videoMessage:{caption:"compare",contextInfo:info}}]){
    const task=store.begin({...owner,message:{...owner.message,message}});
    assert.equal(task.referenced.answer,"Referência A");
    assert.doesNotMatch(serializeHistory([task.referenced]),/Referência B|injected quote/);
 }
 const privateVoice={audioMessage:{ptt:true,viewOnce:true,contextInfo:info}};
 assert.equal(store.begin({...owner,message:{...owner.message,message:privateVoice}}).referenced,null);
});

test("explicit media type references recover the correct delivered summary despite later unrelated turns",async()=>{
 const {mediaHistory,typedReference}=require("../src/utils/aiMultimodalContext");
 const store=createMultimodalContext(),owner={...ctx(),sock:{user:{id:"555@s.whatsapp.net"}}};
 const sent=id=>({key:{id,remoteJid:owner.chat,fromMe:true}});
 store.complete(store.begin(owner),"document","Resuma","Prazo: 30 de dezembro.",sent("PDF_1"));
 store.complete(store.begin(owner),"image","Analise","Imagem de teste.",sent("IMG_1"));
 for(let i=0;i<3;i++)store.complete(store.begin(owner),"text","Outro assunto","Resposta "+i);
 const task=store.begin(owner);
 assert.equal(task.history.length,3);
 assert.equal(typedReference("e aquele PDF?"),"document");
 assert.equal(typedReference("Crie um PDF"),null);
 assert.equal(typedReference("compare aquele PDF com essa imagem"),null);
 assert.equal(isFollowup(task,"Qual era o prazo daquele PDF?"),true);
 await answerFollowup(task,"Qual era o prazo daquele PDF?",{ask:async messages=>{
   assert.match(messages[1].content,/Prazo: 30 de dezembro/);
   assert.doesNotMatch(messages[1].content,/Imagem de teste|Outro assunto|PDF_1/);
   return {text:"30 de dezembro."};
 }});
 assert.match(mediaHistory(task,"compare com a imagem anterior"),/Imagem de teste/);
 assert.doesNotMatch(mediaHistory(task,"compare com a imagem anterior"),/Prazo/);
 const missing=await answerFollowup(task,"Sobre o vídeo anterior, qual a duração?",{ask:()=>assert.fail("do not invent missing media")});
 assert.match(missing.text,/Reenvia o arquivo/);
 const other=store.begin({...owner,sessionId:"other"});
 assert.equal(isFollowup(other,"Qual era o prazo daquele PDF?"),true);
 const isolated=await answerFollowup(other,"Qual era o prazo daquele PDF?",{ask:()=>assert.fail("another scope must not supply context")});
 assert.match(isolated.text,/Reenvia o arquivo/);
});

test("explicit comparison resolves two distinct earlier media descriptions after history eviction and never substitutes unrelated turns",async()=>{
 const {typedReferences,historyForRequest,mediaHistory}=require("../src/utils/aiMultimodalContext");
 const store=createMultimodalContext(),owner=ctx();
 const sent=id=>({key:{id,fromMe:true,remoteJid:owner.chat}});
 store.complete(store.begin(owner),"image","Analise","Imagem: fundo azul.",sent("IMG_COMPARE"));
 store.complete(store.begin(owner),"document","Resuma","PDF: fundo vermelho.",sent("PDF_COMPARE"));
 for(let i=0;i<3;i++)store.complete(store.begin(owner),"text","Outro assunto","Resposta irrelevante "+i);
 const task=store.begin(owner),question="Compare aquele PDF com essa imagem";
 assert.deepEqual(typedReferences(question),["document","image"]);
 assert.deepEqual(historyForRequest(task,question).map(t=>t.kind),["document","image"]);
 assert.equal(isFollowup(task,question),true);
 assert.match(mediaHistory(task,question),/fundo azul/);
 const answer=await answerFollowup(task,question,{ask:async m=>{
  assert.match(m[1].content,/fundo azul/);assert.match(m[1].content,/fundo vermelho/);
  assert.doesNotMatch(m[1].content,/irrelevante|IMG_COMPARE|PDF_COMPARE/);
  return {text:"As cores diferem."};
 }});
 assert.equal(answer.text,"As cores diferem.");
 const missing=await answerFollowup(task,"Compare aquele PDF com o vídeo anterior",{ask:()=>assert.fail("missing reference must not invoke model")});
 assert.match(missing.text,/Reenvia o arquivo/);
 assert.deepEqual(historyForRequest(store.begin({...owner,sessionId:"other"}),question),[]);
});
test("local spoken comparison uses the same typed media resolution without forwarding unrelated history",async()=>{
 const {answerLocalVoice}=require("../src/utils/aiLocalVoiceReply");
 const store=createMultimodalContext(),owner=ctx();
 const sent=id=>({key:{id,fromMe:true,remoteJid:owner.chat}});
 store.complete(store.begin(owner),"document","Resuma","Prazo de janeiro.",sent("DOC_VOICE"));
 store.complete(store.begin(owner),"image","Analise","Prazo de fevereiro.",sent("IMG_VOICE"));
 for(let i=0;i<3;i++)store.complete(store.begin(owner),"text","Outro","Irrelevante "+i);
 const task=store.begin(owner);
 const result=await answerLocalVoice(owner,"Compare aquele PDF com essa imagem",task,"gemini",{system:()=>"Fixture",ask:async(p,m)=>{
  assert.match(m[1].content,/Prazo de janeiro/);assert.match(m[1].content,/Prazo de fevereiro/);
  assert.doesNotMatch(m[1].content,/Irrelevante|DOC_VOICE|IMG_VOICE/);
  return {text:"Os prazos diferem."};
 }});
 assert.equal(result.text,"Os prazos diferem.");
 const missing=await answerLocalVoice(owner,"Compare aquele PDF com o vídeo anterior",task,"gemini",{system:()=>"Fixture",ask:()=>assert.fail("missing media")});
 assert.match(missing.text,/Reenvia o arquivo/);
});

test("new ordinary text topic closes implicit media routing but exact typed reference stays available",async()=>{
 const store=createMultimodalContext(),owner=ctx();
 const sent=id=>({key:{id,remoteJid:owner.chat,fromMe:true}});
 store.complete(store.begin(owner),"image","Analise","Imagem azul",sent("IMG_CONTEXT"));
 store.complete(store.begin(owner),"text","Outro assunto","Servidor online",sent("TEXT_CONTEXT"));
 const task=store.begin(owner);
 assert.equal(isFollowup(task,"E qual a versão?"),false);
 assert.equal(isFollowup(task,"Sobre essa imagem, explique"),true);
 await answerFollowup(task,"Sobre essa imagem, explique",{ask:async m=>{
  assert.match(m[1].content,/Imagem azul/);
  assert.doesNotMatch(m[1].content,/Servidor online/);
  return {text:"Azul"};
 }});
});
test("confirmed contextual continuation retains the active chain but omits earlier unrelated media",async()=>{
 const store=createMultimodalContext(),owner=ctx();
 const sent=id=>({key:{id,remoteJid:owner.chat,fromMe:true}});
 store.complete(store.begin(owner),"document","Resuma","PDF irrelevante",sent("DOC_CONTEXT"));
 store.complete(store.begin(owner),"image","Analise","Imagem azul",sent("IMG_CONTEXT"));
 store.complete(store.begin(owner),"text","E a cor?","Azul",sent("FOLLOW_CONTEXT"),undefined,{contextual:true});
 const task=store.begin(owner);
 assert.equal(isFollowup(task,"E por quê?"),true);
 await answerFollowup(task,"E por quê?",{ask:async m=>{
  assert.match(m[1].content,/Imagem azul/);assert.match(m[1].content,/Azul/);
  assert.doesNotMatch(m[1].content,/PDF irrelevante/);
  return {text:"Explicação"};
 }});
 store.complete(store.begin(owner),"text","Sem entrega","Resposta incerta",undefined,undefined,{contextual:true});
 assert.equal(isFollowup(store.begin(owner),"E agora?"),false);
});
test("older descriptions expire individually even when newer turns keep the scope alive",()=>{
 let time=100;const store=createMultimodalContext({now:()=>time}),owner=ctx();
 store.complete(store.begin(owner),"image","Analise","Antiga",{key:{id:"OLD_IMG",remoteJid:owner.chat,fromMe:true}});
 time+=TTL-1;
 store.complete(store.begin(owner),"text","Novo assunto","Resposta recente");
 time+=1;
 const task=store.begin(owner);
 assert.equal(task.history.length,1);
 assert.equal(task.history[0].answer,"Resposta recente");
 assert.equal(task.references.length,0);
 assert.deepEqual(require("../src/utils/aiMultimodalContext").historyForRequest(task,"Sobre essa imagem"),[]);
});

test("short Portuguese continuation preserves the active subject and never resurrects expired context",()=>{
 let time=100;const store=createMultimodalContext({now:()=>time}),owner=ctx();
 store.complete(store.begin(owner),"image","Analise","Descrição");
 for(const text of ["pross","prossiga!","continua","retoma","manda mais","explica melhor"]){
  assert.equal(isFollowup(store.begin(owner),text),true,text);
 }
 assert.equal(isFollowup(store.begin(owner),"prossiga com o deploy"),false);
 assert.ok(!Object.hasOwn(store.begin(owner).history[0],"turnExpires"));
 assert.ok(Object.values(store.begin(owner).history[0]).every(v=>typeof v==="string"));
 time+=TTL;
 assert.equal(isFollowup(store.begin(owner),"pross"),false);
});
test("explicit reference continuation is anchored instead of incorporating an unrelated preceding attachment",async()=>{
 const {explicitContext}=require("../src/utils/aiMultimodalContext");
 const store=createMultimodalContext(),owner=ctx();
 const sent=id=>({key:{id,remoteJid:owner.chat,fromMe:true}});
 store.complete(store.begin(owner),"image","Analise","Imagem inicial",sent("IMG_ANCHOR"));
 store.complete(store.begin(owner),"document","Resuma","PDF irrelevante",sent("DOC_OTHER"));
 const task=store.begin(owner);
 assert.equal(explicitContext(task,"Sobre essa imagem"),true);
 store.complete(task,"text","Sobre essa imagem","Detalhe confirmado da imagem",sent("ANCHOR_REPLY"),undefined,{contextual:true,anchored:true});
 const next=store.begin(owner);
 assert.equal(isFollowup(next,"pross"),true);
 await answerFollowup(next,"pross",{ask:async m=>{
  assert.match(m[1].content,/Detalhe confirmado da imagem/);
  assert.doesNotMatch(m[1].content,/PDF irrelevante/);
  return {text:"Continuação"};
 }});
});

test("spoken and written continuations use the same active chain without unrelated media",async()=>{
 const {answerLocalVoice}=require("../src/utils/aiLocalVoiceReply");
 const store=createMultimodalContext(),owner=ctx();
 const sent=id=>({key:{id,remoteJid:owner.chat,fromMe:true}});
 store.complete(store.begin(owner),"document","Resuma","PDF irrelevante",sent("DOC_FUSION"));
 store.complete(store.begin(owner),"image","Analise","Imagem atual",sent("IMG_FUSION"));
 store.complete(store.begin(owner),"text","E a cor?","Fundo azul",sent("FOLLOW_FUSION"),undefined,{contextual:true});
 const task=store.begin(owner);
 let written,spoken;
 await answerFollowup(task,"prossiga",{ask:async m=>{written=m[1].content;return {text:"ok"};}});
 await answerLocalVoice(owner,"prossiga",task,"gemini",{system:()=>"Fixture",ask:async(_p,m)=>{spoken=JSON.parse(m[1].content).contexto_recente;return {text:"ok"};}});
 assert.match(written,/Imagem atual/);
 assert.match(spoken,/Imagem atual/);
 assert.match(spoken,/Fundo azul/);
 assert.doesNotMatch(written,/PDF irrelevante/);
 assert.doesNotMatch(spoken,/PDF irrelevante/);
 assert.ok(written.includes(spoken));
});

test("expired and unverified explicit media references do not reach the model",async()=>{
 let time=100;const store=createMultimodalContext({now:()=>time}),owner=ctx();
 const question="Qual era o conteúdo daquele PDF?";
 const ask=()=>assert.fail("unverified or expired description must not reach the model");
 store.complete(store.begin(owner),"document","Resuma","Conteúdo não confirmado");
 const unverified=store.begin(owner);
 assert.equal(isFollowup(unverified,question),true);
 assert.match((await answerFollowup(unverified,question,{ask})).text,/Reenvia o arquivo/);
 store.complete(store.begin(owner),"document","Resuma","Conteúdo confirmado",{key:{id:"DOC_VERIFIED",remoteJid:owner.chat,fromMe:true}});
 assert.equal(await answerFollowup(store.begin(owner),question,{ask:async messages=>{
  assert.match(messages[1].content,/Conteúdo confirmado/);
  assert.doesNotMatch(messages[1].content,/Conteúdo não confirmado/);
  return "fixture";
 }}),"fixture");
 time+=TTL+1;
 const expired=store.begin(owner);
 assert.equal(isFollowup(expired,question),true);
 assert.match((await answerFollowup(expired,question,{ask})).text,/Reenvia o arquivo/);
 assert.equal(isFollowup(expired,"Sobre o PDF, como criar um?"),false);
});
