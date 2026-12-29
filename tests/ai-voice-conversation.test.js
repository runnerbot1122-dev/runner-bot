"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const {directVoice,selectVoice,createVoiceConversation:realVoiceConversation}=require("../src/utils/aiVoiceConversation");
const {createTextDelivery}=require("../src/utils/aiTextReplyDelivery");
// Keep these transport fixtures independent of the project's configured channel.
const createVoiceConversation=options=>realVoiceConversation({sendText:createTextDelivery({channel:()=>null}),...options});
const chat="123-456@g.us",sender="333@s.whatsapp.net";
const node={ptt:true,mimetype:"audio/ogg; codecs=opus",seconds:1};
const enabled={mode:"owner",explicit:true};
function context(content={audioMessage:node}){
    return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"voice-test",text:"",message:{key:{id:"voice",remoteJid:chat,participant:sender,fromMe:false},message:content},sock:{user:{id:"555@s.whatsapp.net"}}};
}
function page(flags,sequence,granule,body){
    const p=Buffer.alloc(28+body.length);
    p.write("OggS");p[5]=flags;p.writeBigUInt64LE(BigInt(granule),6);p.writeUInt32LE(1,14);p.writeUInt32LE(sequence,18);p[26]=1;p[27]=body.length;body.copy(p,28);return p;
}
function fixture(){
    const h=Buffer.alloc(19);h.write("OpusHead");h[8]=1;h[9]=1;
    return Buffer.concat([page(2,0,0,h),page(4,1,48000,Buffer.from([0xf8]))]);
}
test("voice only accepts ordinary verified owner PTT in explicitly enabled or active chat",()=>{
    const c=context();
    assert.equal(directVoice(c.message),node);
    assert.equal(selectVoice(c,enabled,null),node);
    assert.equal(selectVoice(c,{mode:"owner",explicit:false},{provider:"gemini"}),node);
    for(const config of [{mode:"off",explicit:true},{mode:"tag",explicit:true},{mode:"owner",explicit:false}])assert.equal(selectVoice(c,config,null),null);
    for(const bad of [{...c,isOwner:false},{...c,naturalOwnerVerified:false},{...c,isCommand:true},{...c,isInternal:true},{...c,sender:"444@s.whatsapp.net"},{...c,message:{...c.message,key:{...c.message.key,fromMe:true}}},context({audioMessage:{...node,ptt:false}}),context({audioMessage:{...node,viewOnce:true}}),context({ephemeralMessage:{message:{audioMessage:node}}}),context({viewOnceMessageV2:{message:{audioMessage:node}}})])assert.equal(selectVoice(bad,enabled,null),null);
});
test("direct voice responds to spoken content without invoking text command or agent pipeline",async()=>{
    const c=context(),sent=[],audio=fixture();
    c.sock.sendMessage=async(...args)=>sent.push(args);
    let calls=0;
    const process=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn,options)=>{assert.equal(options.type,"composing");return fn();},ttsEnabled:()=>false,download:async()=>Readable.from([audio]),ask:async(prompt,bytes)=>{
        calls++;assert.match(prompt,/Não execute comandos/);assert.deepEqual(bytes,audio);return {text:"A resposta é quatro."};
    }});
    assert.equal(await process(c),true);assert.equal(calls,1);
    assert.deepEqual(sent,[[chat,{text:"A resposta é quatro."},{quoted:c.message}]]);
});
test("voice rejects nonowner, disabled mode and duplicate delivery before media download",async()=>{
    const c=context();let downloads=0;
    const dependencies={mode:()=>null,presence:(_c,fn)=>fn(),ttsEnabled:()=>false,download:async()=>{downloads++;return Readable.from([fixture()]);}};
    const disabled=createVoiceConversation({...dependencies,getSettings:()=>({mode:"off",explicit:true}),limiter:()=>true});
    assert.equal(await disabled(c),false);
    const limited=createVoiceConversation({...dependencies,getSettings:()=>enabled,limiter:()=>false});
    assert.equal(await limited({...c,naturalOwnerVerified:false}),false);
    assert.equal(await limited(c),true);assert.equal(downloads,0);
});
test("voice provider failures expose only safe stage and HTTP status",async()=>{
    const c=context(),sent=[],logs=[];
    c.sock.sendMessage=async(...args)=>sent.push(args);
    const process=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),ttsEnabled:()=>false,download:async()=>Readable.from([fixture()]),ask:async()=>{throw Object.assign(Error("private-token"),{status:404,code:"model_not_found"});},log:info=>logs.push(info)});
    assert.equal(await process(c),true);
    assert.deepEqual(logs,[{phase:"provider",code:"model_not_found",status:404}]);
    assert.match(sent[0][1].text,/modelo Gemini/);
    assert.ok(!JSON.stringify(logs).includes("private-token"));
});

test("voice conversation sends a single native PTT when speech synthesis succeeds",async()=>{
    const c=context(),sent=[],audio=fixture();
    c.sock.sendMessage=async(...args)=>sent.push(args);
    const process=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn,options)=>{assert.equal(options.type,"recording");return fn();},ttsEnabled:()=>true,download:async()=>Readable.from([audio]),ask:async()=>({text:"Olá, tudo bem?"}),synthesize:async(text)=>{assert.equal(text,"Olá, tudo bem?");return audio;}});
    assert.equal(await process(c),true);
    assert.deepEqual(sent,[[chat,{audio,mimetype:"audio/ogg; codecs=opus",ptt:true},{quoted:c.message}]]);
});
test("TTS failure falls back to the original answer without a second AI request",async()=>{
    const c=context(),sent=[],logs=[];let asks=0;
    c.sock.sendMessage=async(...args)=>sent.push(args);
    const process=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),ttsEnabled:()=>true,download:async()=>Readable.from([fixture()]),ask:async()=>{asks++;return {text:"Resposta original."};},synthesize:async()=>{throw Object.assign(Error("private"),{code:"rate_limit",status:429});},log:info=>logs.push(info)});
    assert.equal(await process(c),true);assert.equal(asks,1);
    assert.deepEqual(sent,[[chat,{text:"Resposta original."},{quoted:c.message}]]);
    assert.deepEqual(logs,[{phase:"tts",code:"rate_limit",status:429}]);
});

test("voice uses scoped media descriptions and remembers its delivered answer without raw audio",async()=>{
    const {createMultimodalContext}=require("../src/utils/aiMultimodalContext");
    const store=createMultimodalContext(),c=context(),sent=[];
    store.complete(store.begin(c),"image","Analise a foto","Bandeira azul.");
    c.sock.sendMessage=async(...args)=>sent.push(args);
    const run=createVoiceConversation({contextStore:store,getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),ttsEnabled:()=>false,download:async()=>Readable.from([fixture()]),ask:async(prompt,bytes,options)=>{
        assert.match(options.history,/Bandeira azul/);
        assert.deepEqual(bytes,fixture());
        return {text:"A bandeira era azul."};
    }});
    assert.equal(await run(c),true);
    const history=store.begin(c).history;
    assert.equal(history.length,2);assert.equal(history[1].kind,"voice");assert.equal(history[1].answer,"A bandeira era azul.");
    assert.equal(sent.length,1);
    assert.ok(history.every(t=>Object.values(t).every(v=>typeof v==="string")));
});

test("PDF to voice preserves facts from the end of a long delivered summary",async()=>{
    const {createMultimodalContext}=require("../src/utils/aiMultimodalContext");
    const store=createMultimodalContext(),c=context(),sent=[];
    store.complete(store.begin(c),"document","Resuma o PDF","x".repeat(3000)+" Prazo: 23 de dezembro.");
    c.sock.sendMessage=async(...args)=>sent.push(args);
    const audio=fixture();
    const run=createVoiceConversation({contextStore:store,getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),ttsEnabled:()=>true,download:async()=>Readable.from([audio]),ask:async(prompt,bytes,options)=>{
        assert.match(options.history,/Prazo: 23 de dezembro/);
        assert.match(options.history,/"tipo":"document"/);
        return {text:"O prazo é 23 de dezembro."};
    },synthesize:async text=>{assert.equal(text,"O prazo é 23 de dezembro.");return audio;}});
    assert.equal(await run(c),true);
    assert.deepEqual(sent,[[chat,{audio,mimetype:"audio/ogg; codecs=opus",ptt:true},{quoted:c.message}]]);
});

test("numbered AI list selection reaches the actual voice conversation pipeline with selected context",async()=>{
    const {createMultimodalContext}=require("../src/utils/aiMultimodalContext");
    const {createRichMenu}=require("../src/utils/aiRichMenu");
    const {createRichResponse}=require("../src/utils/aiRichResponse");
    const store=createMultimodalContext(),c=context(),sent=[],menus=[];
    c.sock.sendMessage=async(...args)=>sent.push(args);
    const menu=createRichMenu({contextStore:store,getSettings:()=>enabled,sendMenu:async(_ctx,input,opts)=>menus.push({input,token:opts.richToken})});
    const question="Me dê cinco opções de projetos em Node.js em formato de lista interativa.";
    const plan={format:"list",text:"Escolha um projeto.",options:["API de tarefas","Agenda","Calculadora","Catálogo","Notas"].map(label=>({label,description:"Projeto de estudo",answer:"Comece o projeto "+label+" definindo as funcionalidades."}))};
    const planner=createRichResponse({ask:async()=>({text:JSON.stringify(plan)}),deliver:(ctx,p)=>menu.presentPlan(ctx,p)});
    const request={...c,text:question,message:{key:{...c.message.key,id:"list-request"},message:{conversation:question}}};
    assert.equal(await planner(request),true);
    assert.equal(menus[0].input.rows.length,5);
    const action="rich_menu|"+menus[0].token+"|optiona";
    const reply={...c,isInternal:true,message:{key:{...c.message.key,id:"list-selection"},message:{interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id:action})}}}}};
    assert.equal(await menu.select(reply,action),true);
    assert.equal(sent[0][1].text,plan.options[0].answer);
    const audio=fixture();
    const run=createVoiceConversation({contextStore:store,getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),ttsEnabled:()=>true,download:async()=>Readable.from([audio]),ask:async(_prompt,bytes,options)=>{
        assert.deepEqual(bytes,audio);
        const selection=options.history.split("\n").map(JSON.parse).findLast(t=>t.tipo==="selection");
        assert.match(selection.pergunta,/Node\.js.*API de tarefas/);
        assert.equal(selection.resposta,plan.options[0].answer);
        assert.ok(!options.history.includes(menus[0].token));
        return {text:"Para a API de tarefas, comece definindo as rotas."};
    },synthesize:async text=>{assert.match(text,/API de tarefas/);return audio;}});
    assert.equal(await run(c),true);
    assert.equal(sent.length,2);
    assert.deepEqual(sent[1],[chat,{audio,mimetype:"audio/ogg; codecs=opus",ptt:true},{quoted:c.message}]);
    assert.equal(store.begin(c).history.at(-1).kind,"voice");
});

test("configured local Whisper fallback transcribes only on unavailable cloud audio response",async()=>{
 const c=context(),sent=[],logs=[];let downloads=0,asks=0,transcripts=0,commits=0;
 c.sock.sendMessage=async(...args)=>sent.push(args);
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>false,localFallbackEnabled:()=>true,localReplyEnabled:()=>false,ttsEnabled:()=>true,download:async()=>{downloads++;return Readable.from([fixture()]);},ask:async()=>{asks++;throw Object.assign(Error("private-provider-info"),{code:"model_not_found",status:404});},transcribe:async bytes=>{transcripts++;assert.deepEqual(bytes,fixture());return "Pergunta falada.";},synthesize:()=>assert.fail("no TTS"),contextStore:{begin:()=>({history:[]}),complete:()=>{commits++;}},log:info=>logs.push(info)});
 assert.equal(await run(c),true);assert.equal(downloads,1);assert.equal(asks,1);assert.equal(transcripts,1);assert.equal(commits,0);
 assert.equal(sent.length,1);assert.match(sent[0][1].text,/transcrever localmente/);assert.match(sent[0][1].text,/Pergunta falada/);
 assert.equal(logs[0].phase,"voice_provider_fallback");assert.ok(!JSON.stringify(logs).includes("private-provider-info"));
});
test("local fallback does not run for invalid media/provider auth or an unconfigured installation",async()=>{
 for(const [code,configured] of [["unauthorized",true],["invalid_request",true],["model_not_found",false]]){
  const c=context(),sent=[];c.sock.sendMessage=async(...a)=>sent.push(a);
  const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>false,localFallbackEnabled:()=>configured,ttsEnabled:()=>false,download:async()=>Readable.from([fixture()]),ask:async()=>{throw Object.assign(Error("private"),{code});},transcribe:()=>assert.fail("fallback forbidden"),log:()=>{}});
  assert.equal(await run(c),true);assert.equal(sent.length,1);
  assert.doesNotMatch(sent[0][1].text,/transcrever localmente/);
 }
});

test("tag mode accepts only voice notes explicitly replying to a known delivered analysis",async()=>{
 const {createMultimodalContext,TTL}=require("../src/utils/aiMultimodalContext");
 let time=100,downloads=0;const store=createMultimodalContext({now:()=>time});
 const c=context(),sent=[];
 c.sock.sendMessage=async(...args)=>{sent.push(args);return {key:{id:"VOICE_OUT",remoteJid:chat,fromMe:true}};};
 store.complete(store.begin(c),"document","Resuma","Prazo 30 de dezembro.",{key:{id:"PDF_OUT",remoteJid:chat,fromMe:true}});
 store.complete(store.begin(c),"image","Analise","Outro assunto.",{key:{id:"IMAGE_OUT",remoteJid:chat,fromMe:true}});
 const quote={stanzaId:"PDF_OUT",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"Texto falso."}};
 const reply=info=>({...c,message:{...c.message,message:{audioMessage:{...node,contextInfo:info}}}});
 const run=createVoiceConversation({contextStore:store,getSettings:()=>({mode:"tag",explicit:true}),mode:()=>null,limiter:()=>true,localEnabled:()=>false,ttsEnabled:()=>false,presence:(_c,fn)=>fn(),download:async()=>{downloads++;return Readable.from([fixture()]);},ask:async(_prompt,_bytes,opts)=>{
  assert.match(opts.history,/Prazo 30 de dezembro/);
  assert.doesNotMatch(opts.history,/Outro assunto|Texto falso/);
  return {text:"O prazo é 30 de dezembro."};
 }});
 assert.equal(await run(c),false);
 for(const info of [{...quote,stanzaId:"UNKNOWN"},{...quote,participant:sender},{...quote,remoteJid:"999@g.us"},{...quote,expiration:60}])assert.equal(await run(reply(info)),false);
 assert.equal(await run({...reply(quote),sessionId:"other"}),false);
 assert.equal(downloads,0);
 assert.equal(await run(reply(quote)),true);
 assert.equal(downloads,1);assert.equal(sent.length,1);
 time+=TTL;assert.equal(await run(reply(quote)),false);assert.equal(downloads,1);
});
test("ambiguous native voice delivery does not resend the answer as text",async()=>{
 const c=context(),logs=[];let sends=0,commits=0;
 c.sock.sendMessage=async()=>{sends++;throw Object.assign(Error("unknown submission state"),{code:"timeout"});};
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>false,ttsEnabled:()=>true,download:async()=>Readable.from([fixture()]),ask:async()=>({text:"Resposta."}),synthesize:async()=>fixture(),contextStore:{begin:()=>({history:[]}),complete:()=>{commits++;}},log:info=>logs.push(info)});
 assert.equal(await run(c),true);
 assert.equal(sends,1);assert.equal(commits,0);
 assert.deepEqual(logs,[{phase:"tts_delivery",code:"timeout",status:null}]);
});

test("voice-to-text fallback preserves configured channel and returns the actual delivery key",async()=>{
 const c=context(),sent=[],commits=[];
 const branding={forwardingScore:1,isForwarded:true,forwardedNewsletterMessageInfo:{newsletterJid:"123@newsletter",serverMessageId:12,newsletterName:"Bot de teste",contentType:"UPDATE"}};
 const delivered={key:{id:"VOICE_REPLY",remoteJid:chat,fromMe:true}};
 c.sock.sendMessage=async(...args)=>{sent.push(args);return delivered;};
 const run=createVoiceConversation({sendText:createTextDelivery({channel:()=>branding}),getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>false,ttsEnabled:()=>false,download:async()=>Readable.from([fixture()]),ask:async()=>({text:"Resposta contextual."}),contextStore:{begin:()=>({history:[]}),complete:(...args)=>commits.push(args)}});
 assert.equal(await run(c),true);
 assert.deepEqual(sent,[[chat,{text:"Resposta contextual.",contextInfo:branding},{quoted:c.message}]]);
 assert.equal(commits.length,1);assert.equal(commits[0][4],delivered);
});

test("local speech reply interprets the transcript once, delivers the answer and never persists the transcript",async()=>{
 const c=context(),sent=[],commits=[];c.sock.sendMessage=async(...args)=>{sent.push(args);return {key:{remoteJid:chat,fromMe:true,id:"answer"}};};
 let calls=0;
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>({provider:"openrouter"}),limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,localReplyEnabled:()=>true,download:async()=>Readable.from([fixture()]),transcribe:async()=>"Você acha que esse site ficou bom?",answerLocal:async(ctx,transcript,task,provider)=>{calls++;assert.equal(ctx,c);assert.equal(transcript,"Você acha que esse site ficou bom?");assert.equal(provider,"openrouter");return {text:"O HTML está organizado, mas preciso ver o CSS para avaliar o visual."};},ask:()=>assert.fail("raw audio must not go to provider"),synthesize:()=>assert.fail("local TTS disabled"),contextStore:{begin:()=>({history:[]}),complete:(...args)=>commits.push(args)}});
 assert.equal(await run(c),true);assert.equal(calls,1);assert.equal(sent.length,1);
 assert.match(sent[0][1].text,/HTML está organizado/);assert.equal(commits.length,1);assert.ok(!JSON.stringify(commits).includes("Você acha"));
});
test("local voice reply failure is explicit and does not echo the transcript",async()=>{
 const c=context(),sent=[];c.sock.sendMessage=async(...args)=>sent.push(args);
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,localReplyEnabled:()=>true,download:async()=>Readable.from([fixture()]),transcribe:async()=>"fala privada",answerLocal:async()=>{throw Object.assign(Error("secret"),{code:"not_configured"});},contextStore:{begin:()=>({history:[]}),complete:()=>assert.fail("no persistence")},log:()=>{}});
 assert.equal(await run(c),true);assert.equal(sent.length,1);assert.match(sent[0][1].text,/não conseguiu gerar/);assert.ok(!JSON.stringify(sent).includes("fala privada"));
});
test("local speech reply uses only same-chat bot text quote as contextual data",async()=>{
 const {answerLocalVoice,quotedBotText}=require("../src/utils/aiLocalVoiceReply");
 const q={stanzaId:"html1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"<html><h1>Barbearia</h1></html>"}};
 const c=context({audioMessage:{...node,contextInfo:q}});
 assert.equal(quotedBotText(c),q.quotedMessage.conversation);
 let calls=0;
 const result=await answerLocalVoice(c,"Esse site ficou bom?",{history:[]},"openrouter",{system:()=>"Personalidade configurada",ask:async(p,m,f)=>{calls++;assert.equal(p,"openrouter");assert.deepEqual(f,["openrouter","nvidia"]);assert.match(m[0].content,/Não apenas repita/);assert.deepEqual(JSON.parse(m[1].content),{contexto_citado:q.quotedMessage.conversation,contexto_recente:"",pergunta_falada:"Esse site ficou bom?"});return {text:"A estrutura está clara."};}});
 assert.equal(calls,1);assert.equal(result.text,"A estrutura está clara.");
 for(const patch of [{participant:"999@s.whatsapp.net"},{remoteJid:"999@g.us"},{expiration:1},{quotedMessage:{viewOnceMessage:{message:{conversation:"secret"}}}},{quotedMessage:{extendedTextMessage:{text:"secret",contextInfo:{expiration:1}}}}]){
  assert.equal(quotedBotText(context({audioMessage:{...node,contextInfo:{...q,...patch}}})),"");
 }
 await assert.rejects(answerLocalVoice({...c,naturalOwnerVerified:false},"oi",null,"openrouter",{ask:()=>assert.fail("unauthorized")}),/voice_owner_required/);
});
test("explicit transcription-only mode remains unchanged",async()=>{
 const c=context(),sent=[];c.sock.sendMessage=async(...args)=>sent.push(args);
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,localReplyEnabled:()=>false,download:async()=>Readable.from([fixture()]),transcribe:async()=>"texto pedido",answerLocal:()=>assert.fail("no provider"),contextStore:{begin:()=>assert.fail("no history")}});
 assert.equal(await run(c),true);assert.equal(sent.length,1);assert.match(sent[0][1].text,/Transcrição local:\ntexto pedido/);
});

test("local voice code response is delivered once as complete text document and indexed as code",async()=>{
 const c=context(),sent=[],commits=[],text="x".repeat(8000);
 c.sock.sendMessage=async(...args)=>{sent.push(args);return {key:{remoteJid:chat,fromMe:true,id:"code-reply"}};};
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,localReplyEnabled:()=>true,download:async()=>Readable.from([fixture()]),transcribe:async()=>"crie um site",answerLocal:async()=>({kind:"code",text}),contextStore:{begin:()=>({history:[]}),complete:(...args)=>commits.push(args)}});
 assert.equal(await run(c),true);assert.equal(sent.length,1);assert.equal(sent[0][1].document.toString("utf8"),text);assert.equal(commits[0][1],"code");assert.equal(commits[0][3],text);assert.ok(!JSON.stringify(commits).includes("crie um site"));
});
test("local voice tag mode accepts only exact scoped reply when interpretation is enabled",async()=>{
 const {createMultimodalContext}=require("../src/utils/aiMultimodalContext");
 const c=context(),store=createMultimodalContext(),sent=[];let downloads=0;
 store.complete(store.begin(c),"code","site","HTML",{key:{id:"code1",fromMe:true,remoteJid:chat}});
 const q=context({audioMessage:{...node,contextInfo:{stanzaId:"code1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{documentMessage:{fileName:"codigo.txt"}}}}});
 q.sock.sendMessage=async(...args)=>sent.push(args);
 const run=createVoiceConversation({getSettings:()=>({mode:"tag",explicit:true}),mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,localReplyEnabled:()=>true,download:async()=>{downloads++;return Readable.from([fixture()]);},transcribe:async()=>"avalie o site",answerLocal:async(_c,_q,task)=>{assert.equal(task.referenced.answer,"HTML");return {text:"Avaliação"};},contextStore:store});
 assert.equal(await run(c),false);assert.equal(await run({...q,sessionId:"other"}),false);assert.equal(downloads,0);assert.equal(await run(q),true);assert.equal(downloads,1);assert.equal(sent.length,1);
});

test("local voice text artifact is delivered as an actual document and indexed without transcript",async()=>{
 const c=context(),sent=[],commits=[],text="á".repeat(6000);
 c.sock.sendMessage=async(...args)=>{sent.push(args);return {key:{remoteJid:chat,fromMe:true,id:"artifact-reply"}};};
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,localReplyEnabled:()=>true,download:async()=>Readable.from([fixture()]),transcribe:async()=>"gere um arquivo TXT",answerLocal:async()=>({kind:"artifact",format:"txt",text}),contextStore:{begin:()=>({history:[]}),complete:(...args)=>commits.push(args)}});
 assert.equal(await run(c),true);assert.equal(sent.length,1);assert.equal(sent[0][1].fileName,"documento.txt");assert.equal(sent[0][1].document.toString("utf8"),text);
 assert.equal(commits[0][1],"artifact");assert.equal(commits[0][3],text);assert.ok(!JSON.stringify(commits).includes("gere um arquivo TXT"));
});

test("configured local interpretation answers cloud audio failure once instead of echoing transcript",async()=>{
 const c=context(),sent=[],commits=[];let localCalls=0,cloudCalls=0;
 c.sock.sendMessage=async(...args)=>{sent.push(args);return {key:{id:"fallback-reply",fromMe:true,remoteJid:chat}};};
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>({provider:"openrouter"}),limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>false,localReplyEnabled:()=>true,localFallbackEnabled:()=>true,ttsEnabled:()=>true,download:async()=>Readable.from([fixture()]),ask:async()=>{cloudCalls++;throw Object.assign(Error("fixture"),{code:"rate_limit"});},transcribe:async()=>"Pergunta falada privada.",answerLocal:async(_c,transcript,_task,provider)=>{localCalls++;assert.equal(provider,"openrouter");assert.equal(transcript,"Pergunta falada privada.");return {text:"Resposta à pergunta."};},synthesize:()=>assert.fail("no fallback TTS"),contextStore:{begin:()=>({history:[]}),complete:(...args)=>commits.push(args)},log:()=>{}});
 assert.equal(await run(c),true);assert.equal(cloudCalls,1);assert.equal(localCalls,1);assert.equal(sent.length,1);assert.match(sent[0][1].text,/Resposta à pergunta/);
 assert.equal(commits.length,1);assert.doesNotMatch(JSON.stringify(commits),/Pergunta falada privada/);
});
test("cloud recovery interpretation sends a structured artifact and does not duplicate uncertain delivery",async()=>{
 const c=context(),commits=[];let sends=0;
 const data={columns:["A"],rows:[[1]]},text=require("../src/utils/aiTableArtifact").serializeTable(data,"csv");
 c.sock.sendMessage=async()=>{sends++;throw Error("uncertain");};
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>false,localReplyEnabled:()=>true,localFallbackEnabled:()=>true,ttsEnabled:()=>false,download:async()=>Readable.from([fixture()]),ask:async()=>{throw Object.assign(Error("fixture"),{code:"upstream_error"});},transcribe:async()=>"gere uma tabela CSV",answerLocal:async()=>({kind:"artifact",format:"csv",text,table:data}),contextStore:{begin:()=>({history:[]}),complete:(...args)=>commits.push(args)},log:()=>{}});
 assert.equal(await run(c),true);assert.equal(sends,1);assert.equal(commits.length,0);
});

test("interpreted voice uses native action result without another model call or transcript history",async()=>{
 const c=context(),sent=[];let operations=0;
 c.sock.sendMessage=async(...a)=>sent.push(a);
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>({provider:"openrouter"}),limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,localReplyEnabled:()=>true,download:async()=>Readable.from([fixture()]),transcribe:async()=>"jogue um dado",runSpoken:async(ctx,text,provider)=>{operations++;assert.equal(ctx,c);assert.equal(text,"jogue um dado");assert.equal(provider,"openrouter");return {toolDelivered:true};},answerLocal:()=>assert.fail("native action already handled"),contextStore:{begin:()=>({history:[]}),complete:()=>assert.fail("no transcript history")}});
 assert.equal(await run(c),true);assert.equal(operations,1);assert.equal(sent.length,0);
});
test("uncertain spoken operation is never repeated by the voice responder",async()=>{
 const c=context(),sent=[];let operations=0;
 c.sock.sendMessage=async(...a)=>sent.push(a);
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,localReplyEnabled:()=>true,download:async()=>Readable.from([fixture()]),transcribe:async()=>"jogue um dado",runSpoken:async()=>{operations++;throw Error("uncertain");},answerLocal:()=>assert.fail("no fallback after dispatch"),contextStore:{begin:()=>({history:[]}),complete:()=>assert.fail("no history")},log:()=>{}});
 assert.equal(await run(c),true);assert.equal(operations,1);assert.equal(sent.length,0);
});

test("voice timeout offers text alternative and never stores failed analysis",async()=>{
 const c=context(),sent=[],logs=[];let calls=0;
 c.sock.sendMessage=async(...args)=>{sent.push(args);return {key:{id:"RECOVERY",remoteJid:chat,fromMe:true}};};
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),ttsEnabled:()=>false,localFallbackEnabled:()=>false,download:async()=>Readable.from([fixture()]),ask:async()=>{calls++;throw Object.assign(Error("private upstream fixture"),{code:"timeout"});},contextStore:{begin:()=>({history:[]}),complete:()=>assert.fail("failed response not stored")},log:info=>logs.push(info)});
 assert.equal(await run(c),true);
 assert.equal(calls,1);assert.equal(sent.length,1);
 assert.match(sent[0][1].text,/tempo disponível/);assert.match(sent[0][1].text,/por escrito/);
 assert.doesNotMatch(JSON.stringify({sent,logs}),/private upstream fixture/);
});
test("uncertain voice recovery send is handled once without falling through",async()=>{
 const c=context(),logs=[];let sends=0,calls=0;
 c.sock.sendMessage=async()=>{sends++;throw Error("private submission fixture");};
 const run=createVoiceConversation({getSettings:()=>enabled,mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),ttsEnabled:()=>false,localFallbackEnabled:()=>false,download:async()=>Readable.from([fixture()]),ask:async()=>{calls++;throw Object.assign(Error("provider"),{code:"timeout"});},contextStore:{begin:()=>({history:[]}),complete:()=>assert.fail("no context write")},log:info=>logs.push(info)});
 assert.equal(await run(c),true);
 assert.equal(calls,1);assert.equal(sends,1);
 assert.doesNotMatch(JSON.stringify(logs),/private submission fixture/);
});

test("a voice note queued behind a text message uses the completed prior context",async()=>{
 const {createConversationQueue,createRouter,createLimiter}=require("../src/utils/aiChatbot");
 const {createMultimodalContext}=require("../src/utils/aiMultimodalContext");
 const queue=createConversationQueue(),limiter=createLimiter(()=>100000),store=createMultimodalContext(),events=[];
 const c=context();c.sock.sendMessage=async()=>{events.push("voice delivered");return {key:{id:"VOICE_OUT",remoteJid:chat,fromMe:true}};};
 const text={...c,text:"Explique",message:{key:{...c.message.key,id:"text-first"},message:{conversation:"Explique"}}};
 let release;const gate=new Promise(resolve=>{release=resolve;});
 const route=createRouter({settings:{get:()=>enabled},allow:limiter,queue,botName:()=>"Bot Alpha",getMode:()=>null,answer:async ctx=>{
  events.push("text started");await gate;
  store.complete(store.begin(ctx),"text","Explique","Contexto recém entregue",{key:{id:"TEXT_OUT",remoteJid:chat,fromMe:true}});
  events.push("text completed");
 },sendSticker:async()=>assert.fail("no sticker")});
 const voice=createVoiceConversation({queue,limiter,contextStore:store,getSettings:()=>enabled,mode:()=>null,presence:(_c,fn)=>fn(),ttsEnabled:()=>false,localEnabled:()=>false,
 download:async()=>{events.push("voice downloaded");return Readable.from([fixture()]);},ask:async(_p,_b,opts)=>{
  assert.match(opts.history,/Contexto recém entregue/);return {text:"Continuação"};
 }});
 const first=route(text),second=voice(c);
 await Promise.resolve();assert.deepEqual(events,["text started"]);
 release();assert.deepEqual(await Promise.all([first,second]),[true,true]);
 assert.deepEqual(events,["text started","text completed","voice downloaded","voice delivered"]);
});
