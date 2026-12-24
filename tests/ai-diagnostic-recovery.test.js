"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createDiagnosticPlanner}=require("../src/utils/aiDiagnosticPlanner");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const {createNaturalDiagnostics}=require("../src/utils/aiNaturalDiagnostics");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {snapshot}=require("../src/utils/aiHostingStatus");
const sender="12345678901@s.whatsapp.net";
let seq=0;
const ctx=(text="",patch={})=>({chat:sender,sender,isOwner:true,isGroup:false,naturalOwnerVerified:true,sessionId:"recovery-test",prefix:"7",sock:{},message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...patch});
function fixture(run){
    const calls=[];
    const loader=new Map(["devinspect","devcheck","devhost","devgithub","devupdate"].map(n=>[n,{category:"owner",execute(){}}]));
    const registry=createRegistry({loader,runCommand:async c=>{calls.push([c.command,...c.args]);return run?run(c):{status:"completed"};}});
    return {registry,calls,loader};
}
const confirm=(p,id)=>p.confirm(ctx("confirmar diagnostico "+id),id);
test("recovery prepares only unfinished operations and needs a separate confirmation",async()=>{
    let failed=false;
    const f=fixture(c=>{
        if(c.args[0]==="resources"&&!failed){failed=true;return {status:"handled_error"};}
        return {status:"completed"};
    });
    const p=createDiagnosticPlanner(ctx(),{registry:f.registry});
    const first=p.prepare(ctx(),"diagnóstico completo"),r=await confirm(p,first.id);
    assert.equal(r.recoverable,true);
    assert.deepEqual(r.results.map(s=>s.status),["completed","failed","not_started","not_started"]);
    const next=p.prepareRecovery(ctx(),first.id);
    assert.equal(next.parentId,first.id);
    assert.deepEqual(next.steps.map(s=>s.name),["query_hosting","query_github","check_update"]);
    assert.deepEqual(f.calls,[["devhost","status"],["devhost","resources"]]);
    await assert.rejects(confirm(p,first.id),/invalid_confirmation/);
    assert.equal((await confirm(p,next.id)).status,"completed");
    assert.deepEqual(f.calls,[["devhost","status"],["devhost","resources"],["devhost","resources"],["devgithub","ci"],["devupdate"]]);
    assert.throws(()=>p.prepareRecovery(ctx(),first.id),/recovery_unavailable/);
});
test("uncertain delivery and repeated failed recovery are not eligible for another resume",async()=>{
    const uncertain=fixture(()=>{throw Error("unknown delivery");});
    const a=createDiagnosticPlanner(ctx(),{registry:uncertain.registry});
    const first=a.prepare(ctx(),"diagnóstico do ping");
    assert.equal((await confirm(a,first.id)).recoverable,undefined);
    assert.throws(()=>a.prepareRecovery(ctx(),first.id),/recovery_unavailable/);
    assert.equal(uncertain.calls.length,1);
    const failed=fixture(()=>({status:"handled_error"}));
    const b=createDiagnosticPlanner(ctx(),{registry:failed.registry});
    const p=b.prepare(ctx(),"diagnóstico do ping");
    await confirm(b,p.id);
    const r=b.prepareRecovery(ctx(),p.id);
    assert.equal((await confirm(b,r.id)).recoverable,undefined);
    assert.throws(()=>b.prepareRecovery(ctx(),r.id),/recovery_unavailable/);
});
test("recovery is scoped, expires and waits for tool availability",async()=>{
    const f=fixture(()=>({status:"handled_error"}));let now=0;
    const p=createDiagnosticPlanner(ctx(),{registry:f.registry,now:()=>now});
    const a=p.prepare(ctx(),"diagnóstico do ping");await confirm(p,a.id);
    assert.throws(()=>p.prepareRecovery(ctx("",{sessionId:"other"}),a.id),/forbidden/);
    const check=f.loader.get("devcheck");f.loader.delete("devcheck");
    assert.throws(()=>p.prepareRecovery(ctx(),a.id),/tool_unavailable/);
    f.loader.set("devcheck",check);
    now=300000;
    assert.throws(()=>p.prepareRecovery(ctx(),a.id),/recovery_unavailable/);
    assert.equal(p.status(ctx()).recoverable,false);
    assert.equal(f.calls.length,1);
});
test("console presents a recovery plan instead of directly repeating steps",async()=>{
    let fail=true;
    const f=fixture(c=>{if(c.args[0]==="resources"&&fail){fail=false;return {status:"handled_error"};}return {status:"completed"};});
    const r=createConsoleRouter({enabled:true,diagnosticRegistry:f.registry});
    try{
        await r.handle(ctx("7console shell on"));
        const a=await r.handle(ctx("\\ agent plan diagnóstico da hospedagem"));
        const id=/confirmar diagnostico ([a-f0-9]{32})/.exec(a.text)[1];
        assert.match((await r.handle(ctx("confirmar diagnostico "+id))).text,/agent resume/);
        const next=await r.handle(ctx("\\ agent resume "+id));
        assert.match(next.text,/Etapas concluídas não serão repetidas/);
        assert.equal(f.calls.length,2);
        const newId=/confirmar diagnostico ([a-f0-9]{32})/.exec(next.text)[1];
        assert.match((await r.handle(ctx("confirmar diagnostico "+newId))).text,/Diagnóstico concluído/);
        assert.deepEqual(f.calls,[["devhost","status"],["devhost","resources"],["devhost","resources"],["devhost","version"]]);
    }finally{await r.handle(ctx("7console close"));}
});
const question="Quero saber a memória do bot e a versão do Node.js";
test("natural read failure does not prevent an independent requested view",async()=>{
    const f=fixture(),calls=[];
    const read=createNaturalDiagnostics({registry:f.registry,readHosting:async(c,v)=>{calls.push(v);if(v==="resources")throw Error("unavailable");return snapshot(c,v);}});
    const r=await read(ctx(question));
    assert.match(r.text,/parte dos dados/);
    assert.ok(r.text.includes(process.version));
    assert.deepEqual(calls,["resources","version"]);
});
test("only explicit transient read codes permit one retry; persistent failures remain partial",async()=>{
    for(const persistent of [false,true]){
        const f=fixture(),calls=[];
        const read=createNaturalDiagnostics({registry:f.registry,readHosting:async(c,v)=>{
            calls.push(v);
            if(v==="resources"&&(persistent||calls.length===1))throw Object.assign(Error("temporary"),{code:"EAGAIN"});
            return snapshot(c,v);
        }});
        const r=await read(ctx(question));
        assert.deepEqual(calls,["resources","resources","version"]);
        assert.ok(r.text.includes(process.version));
        assert.equal(r.text.includes("consulta recuperada"),!persistent);
        assert.equal(r.text.includes("parte dos dados"),persistent);
    }
});
