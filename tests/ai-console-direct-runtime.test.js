"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
let seq=0;
const chat="12345678901@lid";
function ctx(text,extra={}){
    return {text,chat,sender:chat,isOwner:true,isGroup:false,sessionId:"private",prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,fromMe:false}},...extra};
}
function fixture(now=Date.now){
    const calls=[];
    const router=createConsoleRouter({enabled:true,directPrivateRuntime:true,consumeInactive:true,now,runDraft:async d=>{calls.push(d);return {status:"passed",exitCode:0,output:"42"};}});
    return {calls,router};
}
test("direct private runtime executes compact JS and Python once without a confirmation",async()=>{
    const {router,calls}=fixture();
    await router.handle(ctx("7console js on"));
    await router.handle(ctx("7console py on"));
    for(const [text,language,source] of [["$console.log(6*7)","javascript_async","console.log(6*7)"],["~ print(42)","python","print(42)"]]){
        const m=ctx(text),r=await router.handle(m);
        assert.match(r.text,/Execução concluída/);
        assert.doesNotMatch(r.text,/Confirme/);
        assert.deepEqual(calls.at(-1),{language,source,hash:createHash("sha256").update(source).digest("hex")});
        assert.deepEqual(await router.handle(m),{handled:true});
    }
    assert.equal(calls.length,2);
});
test("direct execution requires active runtime and owner",async()=>{
    const {router,calls}=fixture();
    await router.handle(ctx("$ console.log(42)"));
    await router.handle(ctx("7console js on",{isOwner:false}));
    await router.handle(ctx("7console js on"));
    assert.deepEqual(await router.handle(ctx("$console.log(42)",{isOwner:false})),{handled:false});
    await router.handle(ctx("7console js off"));
    await router.handle(ctx("$ console.log(42)"));
    assert.equal(calls.length,0);
});
test("group still requires confirmation even with private direct runtime enabled",async()=>{
    const {router,calls}=fixture();
    const g="123456-123456@g.us",sender="12345678901@s.whatsapp.net";
    const group=text=>ctx(text,{chat:g,sender,isGroup:true,message:{key:{id:String(++seq),remoteJid:g,participant:sender,fromMe:false}}});
    await router.handle(group("7console js on"));
    assert.match((await router.handle(group("$console.log(42)"))).text,/confirmar [a-f0-9]{32}/);
    assert.equal(calls.length,0);
});
test("rolling cost guard survives console close and expires after ten minutes",async()=>{
    let t=0;
    const {router,calls}=fixture(()=>t);
    await router.handle(ctx("7console js on"));
    for(let i=0;i<10;i++)assert.match((await router.handle(ctx("$console.log(42)"))).text,/Execução concluída/);
    await router.handle(ctx("7console close"));
    await router.handle(ctx("7console js on"));
    assert.match((await router.handle(ctx("$console.log(42)"))).text,/Limite de 10/);
    assert.equal(calls.length,10);
    t=600001;
    await router.handle(ctx("7console js on"));
    assert.match((await router.handle(ctx("$console.log(42)"))).text,/Execução concluída/);
    assert.equal(calls.length,11);
});
test("WhatsApp sends still require their own confirmation",async()=>{
    let sends=0;
    const router=createConsoleRouter({enabled:true,directPrivateRuntime:true,enableBridge:true});
    const sock={sendMessage:async()=>{sends++;return {key:{id:"sent",remoteJid:chat}};}};
    await router.handle(ctx("7console wa on",{sock}));
    const p=await router.handle(ctx("\\ wa text Teste",{sock}));
    assert.match(p.text,/confirmar envio [a-f0-9]{32}/);
    assert.equal(sends,0);
});

test("CODY-style inspection works without activating a runtime or a worker",async()=>{
    const router=createConsoleRouter({enabled:true,consumeInactive:true});
    const m=ctx("$m.quoted");
    m.message.message={extendedTextMessage:{text:m.text,contextInfo:{quotedMessage:{conversation:"hello"}}}};
    const result=await router.handle(m);
    assert.match(result.text,/hello/);
    assert.deepEqual(await router.handle(m),{handled:true});
    assert.deepEqual(await router.handle(ctx("$m.quoted",{isOwner:false})),{handled:false});
});

test("live interface omits legacy activation controls and directly evaluates in groups",async()=>{
    const {liveRequestKind}=require("../src/utils/aiConsoleRouter");
    const calls=[];
    const router=createConsoleRouter({codyMode:true,enabled:true,autoActivate:true,directPrivateRuntime:true,directGroupRuntime:true,runDraft:async d=>{calls.push(d);return {status:"passed",exitCode:0,output:"2"};}});
    for(const text of ["7console status","7console js on","7wa","7py","\\ wa text hello"])assert.equal(liveRequestKind(ctx(text)),null);
    const g="123-456@g.us",sender="123@s.whatsapp.net";
    const m=ctx("$1+1",{chat:g,sender,isGroup:true,message:{key:{id:"group-1",remoteJid:g,participant:sender,fromMe:false}}});
    const result=await router.handle(m);
    assert.match(result.text,/Resultado/);assert.match(result.text,/2/);
    assert.equal(calls[0].source,"return (\n1+1\n);");
    assert.deepEqual(await router.handle(m),{handled:true});
    assert.equal(calls.length,1);
    assert.deepEqual(await router.handle({...m,isOwner:false}),{handled:false});
});
test("live interface fails closed without a worker",async()=>{
    const router=createConsoleRouter({codyMode:true,enabled:true,autoActivate:true});
    assert.match((await router.handle(ctx("$ 1+1"))).text,/Executor isolado indisponível/);
});
