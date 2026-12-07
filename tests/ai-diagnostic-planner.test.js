"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createDiagnosticPlanner,selectSteps}=require("../src/utils/aiDiagnosticPlanner");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const sender="12345678901@s.whatsapp.net";
let seq=0;
const ctx=(text="",changes={})=>({chat:sender,sender,isOwner:true,isGroup:false,sessionId:"diagnostic-test",prefix:"7",sock:{},message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...changes});
function fixture({omit=[],run}={}){
    const calls=[];
    const loader=new Map(["devinspect","devcheck","devhost","devgithub","devupdate"].filter(n=>!omit.includes(n)).map(n=>[n,{category:"owner",execute(){}}]));
    const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return run?run(c):{status:"completed"};}});
    return {registry,calls,loader};
}
test("goal selection is deterministic, bounded and never invents tools or actions",()=>{
    assert.deepEqual(selectSteps("Diagnóstico do ping").map(s=>s.name),["inspect_code","check_code_syntax"]);
    assert.equal(selectSteps("diagnóstico completo").length,4);
    assert.equal(selectSteps("diagnóstico da hospedagem").length,3);
    assert.equal(selectSteps("diagnóstico do GitHub").length,3);
    for(const goal of ["diagnóstico do ping e reinicie","execute qualquer código","publique na main","diagnóstico completo; eval"])assert.throws(()=>selectSteps(goal),/unsupported_goal/);
});
test("plan requires a fresh scoped confirmation, expires and does not repeat",async()=>{
    const f=fixture();let now=0;
    const p=createDiagnosticPlanner(ctx(),{registry:f.registry,now:()=>now});
    const a=p.prepare(ctx(),"diagnóstico completo");
    assert.equal(f.calls.length,0);
    a.steps[0].name="unknown_tool";
    await assert.rejects(p.confirm(ctx("confirmar diagnostico "+a.id,{sessionId:"other"}),a.id),/forbidden/);
    const result=await p.confirm(ctx("confirmar diagnostico "+a.id),a.id);
    assert.equal(result.status,"completed");
    assert.deepEqual(f.calls.map(c=>c.command),["devhost","devhost","devgithub","devupdate"]);
    assert.deepEqual(p.status(ctx()),result);
    await assert.rejects(p.confirm(ctx("confirmar diagnostico "+a.id),a.id),/invalid_confirmation/);
    const b=p.prepare(ctx(),"diagnóstico do ping");now=120000;
    await assert.rejects(p.confirm(ctx("confirmar diagnostico "+b.id),b.id),/invalid_confirmation/);
    assert.equal(f.calls.length,4);
});
test("unavailable or failed tools stop dispatch without fallback or retry",async()=>{
    const missing=fixture({omit:["devcheck"]});
    assert.throws(()=>createDiagnosticPlanner(ctx(),{registry:missing.registry}).prepare(ctx(),"diagnóstico do ping"),/tool_unavailable/);
    const f=fixture({run:async c=>({status:c.args[0]==="resources"?"handled_error":"completed"})});
    const p=createDiagnosticPlanner(ctx(),{registry:f.registry});
    const a=p.prepare(ctx(),"diagnóstico completo");
    const r=await p.confirm(ctx("confirmar diagnostico "+a.id),a.id);
    assert.equal(r.status,"interrupted");
    assert.deepEqual(r.results.map(s=>s.status),["completed","failed","not_started","not_started"]);
    assert.equal(f.calls.length,2);
});
test("console runs actual reviewed ping inspection and syntax commands through registry",async()=>{
    const reports=[];
    const loader=new Map(["devinspect","devcheck"].map(n=>[n,{...require("../src/commands/owner/"+n),category:"owner"}]));
    const registry=createRegistry({loader,runCommand:async c=>{
        const r=await loader.get(c.command).execute(c);
        return {status:r?.ok?"completed":"handled_error"};
    }});
    const router=createConsoleRouter({enabled:true,diagnosticRegistry:registry});
    const message=text=>ctx(text,{reply:async t=>reports.push(t)});
    try{
        await router.handle(message("7console shell on"));
        const p=await router.handle(message("\\ agent plan diagnóstico do ping"));
        assert.match(p.text,/Nenhuma ferramenta executada/);
        const id=/confirmar diagnostico ([a-f0-9]{32})/.exec(p.text)[1];
        assert.equal(reports.length,0);
        const result=await router.handle(message("confirmar diagnostico "+id));
        assert.match(result.text,/Diagnóstico concluído/);
        assert.equal(reports.length,2);
        assert.match(reports[0],/ping/);
        assert.match((await router.handle(message("\\ agent status"))).text,/Diagnóstico concluído/);
    }finally{await router.handle(message("7console close"));}
});
