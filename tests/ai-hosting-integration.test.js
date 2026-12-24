"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {snapshot,formatReport}=require("../src/utils/aiHostingStatus");
const {createRegistry,getRegistry}=require("../src/utils/aiCommandRegistry");
const {directCall,createAgent}=require("../src/utils/aiFunctionCalling");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",sock:{},message:{key:{id:"1",remoteJid:chat,fromMe:false}}};
test("real runtime metrics are available without external API",()=>{
    assert.match(formatReport(snapshot(ctx,"status")),/Uptime do processo: \d+ s/);
    assert.match(formatReport(snapshot(ctx,"resources")),/RSS: \d+\.\d MiB/);
    assert.match(formatReport(snapshot(ctx,"version")),/Node.js: v\d+/);
});
test("provider indicators and commit are bounded; credentials never included",()=>{
    const env={RAILWAY_SERVICE_ID:"private-id",RAILWAY_GIT_COMMIT_SHA:"a".repeat(40),GEMINI_API_KEY:"secret-fixture"};
    assert.match(formatReport(snapshot(ctx,"status",{env})),/Railway/);
    assert.match(formatReport(snapshot(ctx,"version",{env})),/a{40}/);
    for(const view of ["status","resources","version"])assert.doesNotMatch(formatReport(snapshot(ctx,view,{env})),/private-id|secret-fixture/);
    assert.match(formatReport(snapshot(ctx,"version",{env:{RAILWAY_GIT_COMMIT_SHA:"invalid-secret"}})),/indisponível/);
    assert.match(formatReport(snapshot(ctx,"status",{env:{}})),/Não identificado/);
});
test("unauthorized and arbitrary views rejected",()=>{
    for(const c of [{...ctx,isOwner:false},{...ctx,isGroup:true}])assert.throws(()=>snapshot(c,"status"),{code:"forbidden"});
    for(const view of ["env","restart","__proto__"])assert.throws(()=>snapshot(ctx,view),{code:"unknown_view"});
});
test("natural routing and original command registry preserve authorization",async()=>{
    const calls=[];
    const registry=createRegistry({loader:new Map([["devhost",{category:"owner",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
    const text="Bot Alpha, mostra o consumo de memória";
    assert.deepEqual(directCall(text,"Bot Alpha"),{name:"query_hosting",arguments:{view:"resources"}});
    assert.deepEqual(directCall("verifica o status da hospedagem","Bot Alpha"),{name:"query_hosting",arguments:{view:"status"}});
    assert.equal(directCall("mostra as variáveis de ambiente","Bot Alpha"),null);
    await assert.rejects(registry.execute(ctx,{name:"query_hosting",arguments:{view:"env"}}),{code:"invalid_arguments"});
    const agent=createAgent({registry,botName:()=>"Bot Alpha",plan:async()=>{throw Error("unexpected planner");}});
    assert.equal((await agent({ctx:{...ctx,text},messages:[],provider:"gemini",fallback:async()=>{throw Error("unexpected fallback");}})).toolDelivered,true);
    assert.equal(calls[0].command,"devhost");assert.deepEqual(calls[0].args,["resources"]);
    assert.ok(getRegistry().list(ctx).some(t=>t.name==="query_hosting"));
});
