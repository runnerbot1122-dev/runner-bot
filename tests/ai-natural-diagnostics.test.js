"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {hostingGoal,createNaturalDiagnostics}=require("../src/utils/aiNaturalDiagnostics");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createRouter}=require("../src/utils/aiChatbot");
const {snapshot}=require("../src/utils/aiHostingStatus");
const sender="12345678901@s.whatsapp.net",name="Bot Alpha";
const question="Ei Bot Alpha, quero saber se meu servidor está consumindo muita memória e qual versão está rodando";
let seq=0;
const ctx=(text=question,extra={})=>({chat:sender,sender,isOwner:true,isGroup:false,naturalOwnerVerified:true,sessionId:"natural-test",prefix:"7",sock:{user:{id:"999@s.whatsapp.net"}},message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...extra});
function fixture(readHosting=snapshot){
    const calls=[],registry=createRegistry({loader:new Map([["devhost",{category:"owner",execute(){}}]]),runCommand:async()=>{throw Error("must not dispatch legacy command");}});
    const diagnostic=createNaturalDiagnostics({registry,botName:()=>name,readHosting:async(c,v)=>{calls.push(v);return readHosting(c,v);}});
    return {calls,registry,diagnostic};
}
test("natural hosting questions recognize the current bot name and multiple read intentions",()=>{
    assert.deepEqual(hostingGoal(question,name),["hosting_resources","hosting_version"]);
    assert.deepEqual(hostingGoal("quanto de RAM meu bot está usando?",name),["hosting_resources"]);
    assert.deepEqual(hostingGoal("qual versão do Node.js?",name),["hosting_version"]);
    for(const q of ["não quero saber a memória do servidor","quero saber memória do bot e reiniciar","explique a memória do servidor","quero saber um exemplo de memória do bot","oi tudo bem"])assert.equal(hostingGoal(q,name),null);
});
test("multi-step natural answer uses actual Node process data and no model call",async()=>{
    const f=fixture();
    const agent=createAgent({registry:f.registry,botName:()=>name,naturalDiagnostics:f.diagnostic,plan:async()=>{throw Error("must not call model");}});
    const r=await agent({ctx:ctx(),messages:[],provider:"gemini",fallback:async()=>{throw Error("must not fallback");}});
    assert.deepEqual(f.calls,["resources","version"]);
    assert.ok(r.text.includes(process.version));
    assert.match(r.text,/RSS: \d+\.\d MiB/);
    assert.match(r.text,/limite de memória/);
    assert.equal(r.diagnostic,true);
});
test("unverified owner or group does not read internal process metrics",async()=>{
    const f=fixture();
    for(const c of [ctx(question,{naturalOwnerVerified:false}),ctx(question,{isGroup:true,chat:"123-456@g.us"}),ctx(question,{isOwner:false})]){
        assert.match((await f.diagnostic(c)).text,/privado do dono/);
    }
    assert.deepEqual(f.calls,[]);
});
test("failed later read reports partial data without inventing a version or retrying",async()=>{
    const f=fixture((c,v)=>{if(v==="version")throw Error("unavailable");return snapshot(c,v);});
    const r=await f.diagnostic(ctx());
    assert.match(r.text,/parte dos dados/);
    assert.match(r.text,/não consegui confirmar/);
    assert.equal(r.text.includes(process.version),false);
    assert.deepEqual(f.calls,["resources","version"]);
});
test("chatbot mode routes normal conversation through the agent, respects off and nonowner sticker",async()=>{
    const f=fixture(),answers=[],stickers=[];
    const agent=createAgent({registry:f.registry,botName:()=>name,naturalDiagnostics:f.diagnostic});
    let mode="owner";
    const route=createRouter({settings:{get:()=>({mode,explicit:true,sticker:"deboche"})},allow:()=>true,botName:()=>name,getMode:()=>null,answer:async c=>answers.push(await agent({ctx:c,messages:[],provider:"gemini",fallback:async()=>({text:"fallback"})})),sendSticker:async()=>stickers.push(true)});
    assert.equal(await route(ctx()),true);
    assert.equal(answers.length,1);
    assert.ok(answers[0].text.includes(process.version));
    mode="off";
    assert.equal(await route(ctx()),false);
    mode="owner";
    assert.equal(await route(ctx(question,{isOwner:false,naturalOwnerVerified:false})),true);
    assert.equal(stickers.length,1);
    assert.deepEqual(f.calls,["resources","version"]);
});
