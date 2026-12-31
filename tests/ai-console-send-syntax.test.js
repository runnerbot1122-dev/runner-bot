"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {parseSendSyntax}=require("../src/utils/aiConsoleSendSyntax");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const now=()=>Date.parse("2026-12-09T12:00:00.000Z");
const source="const pollMsg = await sock.sendMessage(m.chat, {poll:{name:'Release preference',values:['Stable','Beta'],selectableCount:1,endDate:new Date(Date.now()+28800000),hideVoter:false,canAddOption:true}})";
test("recognizes exact requested syntax without executing JS",()=>{
    assert.deepEqual(parseSendSyntax(source,{now}),{operation:"create_advanced_poll",arguments:{name:"Release preference",values:["Stable","Beta"],selectableCount:1,endDate:"2026-12-09T20:00:00.000Z",hideVoter:false,canAddOption:true}});
    assert.deepEqual(parseSendSyntax("await sock.sendMessage(m.chat,{text:'hello'})"),{operation:"send_text",arguments:{text:"hello"}});
});
test("arbitrary code never reaches trusted socket dispatcher",()=>{
    for(const s of ["console.log(42)","await sock.sendMessage(m.chat,{text:'ok'}); console.log(1)","await sock['sendMessage'](m.chat,{text:'ok'})","await other.sendMessage(m.chat,{text:'ok'})"])assert.equal(parseSendSyntax(s),null);
    for(const s of ["await sock.sendMessage('other',{text:'ok'})","await sock.sendMessage(m.chat,{text:process.env.KEY})","await sock.sendMessage(m.chat,{...payload})","await sock.sendMessage(m.chat,{text:'one',text:'two'})","await sock.sendMessage(m.chat,{text:'ok',__proto__:{}})","await sock.sendMessage(m.chat,{poll:{endDate:new Date(Date.now()+900000000)}})"])assert.throws(()=>parseSendSyntax(s),/invalid_send_syntax/);
});
function fixture(supported=true,clock=now,directPrivateDelivery=false){
    let seq=0;const calls=[],runs=[],chat="12345678901@lid";
    const sock={sendMessage:async(...a)=>{calls.push(a);return {key:{id:"sent",remoteJid:chat}};}};
    const ctx=(text)=>({text,chat,sender:chat,isOwner:true,isGroup:false,sessionId:"s",prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,fromMe:false}},sock});
    const r=createConsoleRouter({enabled:true,directPrivateRuntime:true,enableBridge:true,directPrivateDelivery,now:clock,verifyPoll:async()=>({supported}),runDraft:async d=>{runs.push(d);return {status:"passed",exitCode:0,output:"42"};}});
    return {r,ctx,calls,runs,chat};
}
test("recognized send requires bridge enabled and distinct preview confirmation",async()=>{
    const {r,ctx,calls,runs,chat}=fixture();
    await r.handle(ctx("7console js on"));
    const code="$const result=await sock.sendMessage(m.chat,{text:'hello'})";
    assert.match((await r.handle(ctx(code))).text,/WhatsApp desativado/);
    await r.handle(ctx("7console wa on"));
    const p=await r.handle(ctx(code));
    const id=/confirmar envio ([a-f0-9]{32})/.exec(p.text)[1];
    assert.equal(calls.length,0);assert.equal(runs.length,0);
    assert.match((await r.handle(ctx("confirmar envio "+id))).text,/Envio submetido/);
    assert.deepEqual(calls,[[chat,{text:"hello"}]]);
});
test("unsupported advanced fields never create a send proposal",async()=>{
    const {r,ctx,calls,runs}=fixture(false);
    await r.handle(ctx("7console js on"));await r.handle(ctx("7console wa on"));
    assert.match((await r.handle(ctx("$"+source))).text,/Nenhuma enquete será enviada/);
    assert.equal(calls.length,0);assert.equal(runs.length,0);
});

test("successful single-draft TAP display is compact but diagnostics are preserved",()=>{
    const {compactDraftOutput}=require("../src/utils/aiConsoleResult");
    const output=["TAP version 13","# 42","# hello","# Subtest: async console draft","ok 1 - async console draft","  ---","  duration_ms: 3","  ...","1..1","# tests 1","# suites 0","# pass 1","# fail 0","# duration_ms 200",""].join("\n");
    const r={status:"passed",output,truncated:false};
    assert.equal(compactDraftOutput(r,"javascript_async"),"42\nhello");
    assert.equal(compactDraftOutput({...r,status:"failed"},"javascript_async"),output);
    assert.equal(compactDraftOutput({...r,truncated:true},"javascript_async"),output);
    assert.equal(compactDraftOutput(r,"python"),output);
    assert.equal(compactDraftOutput({...r,output:"42"},"javascript_async"),"42");
    assert.equal(compactDraftOutput({...r,output:output.replace("# fail 0","# fail 1")},"javascript_async"),output.replace("# fail 0","# fail 1"));
});

test("text followed by poll reports cooldown, then prepares and submits native poll after expiry",async()=>{
    let t=now();
    const {r,ctx,calls,runs,chat}=fixture(true,()=>t);
    await r.handle(ctx("7console js on"));
    await r.handle(ctx("7console wa on"));
    const text="$const msg = await sock.sendMessage(m.chat,{text:'Teste'})";
    const poll="$const pollMsg = await sock.sendMessage(m.chat,{poll:{name:'Qual versão você prefere?',values:['Stable','Beta'],selectableCount:1}})";
    const p=await r.handle(ctx(text));
    assert.match((await r.handle(ctx(poll))).text,/envio pendente/);
    const id=/confirmar envio ([a-f0-9]{32})/.exec(p.text)[1];
    assert.match((await r.handle(ctx("confirmar envio "+id))).text,/Envio submetido/);
    assert.match((await r.handle(ctx(poll))).text,/Intervalo entre envios/);
    t+=60001;
    const q=await r.handle(ctx(poll));
    assert.match(q.text,/Qual versão você prefere/);
    const qid=/confirmar envio ([a-f0-9]{32})/.exec(q.text)[1];
    assert.equal(calls.length,1);
    assert.match((await r.handle(ctx("confirmar envio "+qid))).text,/Envio submetido/);
    assert.deepEqual(calls[1],[chat,{poll:{name:"Qual versão você prefere?",values:["Stable","Beta"],selectableCount:1}}]);
    assert.equal(runs.length,0);
});

test("explicit private delivery submits once without confirmation, preserving rate limit and opt-in",async()=>{
    let t=now();
    const {r,ctx,calls,runs,chat}=fixture(true,()=>t,true);
    await r.handle(ctx("7console js on"));
    const code="$const msg = await sock.sendMessage(m.chat,{text:'Teste'})";
    assert.match((await r.handle(ctx(code))).text,/WhatsApp desativado/);
    await r.handle(ctx("7console wa on"));
    const m=ctx(code);
    assert.match((await r.handle(m)).text,/Envio submetido/);
    assert.deepEqual(await r.handle(m),{handled:true});
    assert.equal(calls.length,1);
    assert.match((await r.handle(ctx(code))).text,/Intervalo entre envios/);
    t+=60001;
    assert.match((await r.handle(ctx("\\ wa poll Pergunta | A | B"))).text,/Envio submetido/);
    assert.deepEqual(calls,[[chat,{text:"Teste"}],[chat,{poll:{name:"Pergunta",values:["A","B"],selectableCount:1}}]]);
    assert.equal(runs.length,0);
});
test("direct private delivery never bypasses unsupported advanced fields or owner check",async()=>{
    const {r,ctx,calls}=fixture(false,now,true);
    await r.handle(ctx("7console js on"));
    await r.handle(ctx("7console wa on"));
    assert.match((await r.handle(ctx("$"+source))).text,/Nenhuma enquete será enviada/);
    assert.deepEqual(await r.handle({...ctx("$const msg=await sock.sendMessage(m.chat,{text:'Teste'})"),isOwner:false}),{handled:false});
    assert.equal(calls.length,0);
});

test("recognizes only exact current-message quote syntax",()=>{
    assert.deepEqual(parseSendSyntax("await sock.sendMessage(m.chat,{text:'hello'},{quoted:m})"),{operation:"send_quoted_text",arguments:{text:"hello"}});
    for(const s of ["await sock.sendMessage(m.chat,{text:'hello'},{quoted:other})","await sock.sendMessage(m.chat,{text:'hello'},{quoted:m,extra:true})","await sock.sendMessage(m.chat,{poll:{name:'X'}},{quoted:m})"])assert.throws(()=>parseSendSyntax(s),/invalid_send_syntax/);
});
test("CODY-style current-chat quoted send works in groups without a worker or activation",async()=>{
    const g="123-456@g.us",sender="123@s.whatsapp.net",calls=[];
    const r=createConsoleRouter({codyMode:true,enabled:true,autoActivate:true,enableBridge:true,directGroupDelivery:true});
    const message={key:{id:"incoming",remoteJid:g,participant:sender,fromMe:false}};
    const c={text:"$await sock.sendMessage(m.chat,{text:'hello'},{quoted:m})",chat:g,sender,isOwner:true,isGroup:true,sessionId:"test",prefix:"7",message,sock:{sendMessage:async(...a)=>{calls.push(a);return {key:{id:"sent",remoteJid:g}};}}};
    assert.deepEqual(await r.handle({...c,isOwner:false}),{handled:false});
    assert.match((await r.handle(c)).text,/Envio submetido/);
    assert.deepEqual(await r.handle(c),{handled:true});
    assert.deepEqual(calls,[[g,{text:"hello"},{quoted:message}]]);
});

test("location button card recognizes literal fields and fixed local artwork",()=>{
    const code="await sock.sendLocationButtonCard(m.chat,{title:'Bot Online',subtitle:'Teste',text:'Menu',thumbnail:'menu-image'})";
    assert.deepEqual(parseSendSyntax(code),{operation:"send_location_card",arguments:{title:"Bot Online",subtitle:"Teste",text:"Menu",thumbnail:"menu-image"}});
    for(const s of [code.replace("m.chat","'other'"),code.replace("'menu-image'","'https://example.invalid/img'"),code.replace("'Teste'","process.env.KEY"),code.replace("thumbnail:","buttons:")])assert.throws(()=>parseSendSyntax(s),/invalid_send_syntax/);
});
test("location card is dispatched only to the authorized current group once",async()=>{
    const g="123-456@g.us",sender="123@s.whatsapp.net",calls=[];
    const r=createConsoleRouter({codyMode:true,enabled:true,enableBridge:true,directGroupDelivery:true,sendCard:async(ctx,card)=>{calls.push({chat:ctx.chat,card});return {key:{id:"sent",remoteJid:ctx.chat}};}});
    const c={text:"$await sock.sendLocationButtonCard(m.chat,{title:'Bot Online',subtitle:'Teste',text:'Menu',thumbnail:'menu-image'})",chat:g,sender,isOwner:true,isGroup:true,sessionId:"test",prefix:"7",message:{key:{id:"card1",remoteJid:g,participant:sender,fromMe:false}},sock:{sendMessage:async()=>assert.fail("not expected")}};
    assert.deepEqual(await r.handle({...c,isOwner:false}),{handled:false});
    assert.match((await r.handle(c)).text,/Envio submetido/);
    assert.deepEqual(await r.handle(c),{handled:true});
    assert.deepEqual(calls,[{chat:g,card:{title:"Bot Online",subtitle:"Teste",text:"Menu",thumbnail:"menu-image"}}]);
});
