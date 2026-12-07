"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {catalogFor,validateSelection,selectWithGemini}=require("../src/utils/aiToolSelection");
const {createDiagnosticPlanner}=require("../src/utils/aiDiagnosticPlanner");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const sender="12345678901@s.whatsapp.net";
let seq=0;
const ctx=(text="",changes={})=>({chat:sender,sender,isOwner:true,isGroup:false,sessionId:"selection-test",prefix:"7",sock:{},message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},text,...changes});
const goal="Quero saber se meu servidor está consumindo muita memória e qual versão está rodando";
function fixture(){
    const calls=[];
    const loader=new Map(["devinspect","devcheck","devhost","devgithub","devupdate","ping"].map(n=>[n,{category:n==="ping"?"member":"owner",execute(){}}]));
    const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return {status:"completed"};}});
    return {calls,loader,registry};
}
test("catalog only exposes reviewed read-only diagnostic choices and validates exact ordered IDs",()=>{
    const f=fixture(),catalog=catalogFor(f.registry.list(ctx()));
    assert.equal(catalog.length,16);
    assert.ok(!catalog.some(s=>s.id==="bot_ping"||s.id==="show_menu"));
    assert.deepEqual(validateSelection({steps:["hosting_resources","hosting_version"]},catalog).map(s=>s.arguments),[{view:"resources"},{view:"version"}]);
    for(const output of [{steps:["hosting_resources","hosting_resources"]},{steps:["restart"]},{steps:[{name:"query_hosting",arguments:{view:"status"}}]},{steps:["update"],extra:true},{steps:Array(5).fill("update")},{steps:Array(1)}])assert.throws(()=>validateSelection(output,catalog),/invalid_selection/);
    assert.throws(()=>validateSelection({steps:[]},catalog),/unsupported_goal/);
    f.loader.delete("devhost");
    assert.throws(()=>validateSelection({steps:["hosting_resources"]},catalogFor(f.registry.list(ctx()))),/invalid_selection/);
});
test("Gemini request contains only the goal and local catalog, with bounded structured output",async()=>{
    const catalog=catalogFor(fixture().registry.list(ctx()));let calls=0;
    const fetchImpl=async(url,opts)=>{
        calls++;
        assert.equal(url,"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
        assert.equal(opts.redirect,"error");
        const body=JSON.parse(opts.body);
        assert.deepEqual(JSON.parse(body.contents[0].parts[0].text),{goal,catalog});
        assert.deepEqual(body.generationConfig.responseSchema.properties.steps.items.enum,catalog.map(s=>s.id));
        assert.equal(body.tools,undefined);
        assert.equal(JSON.stringify(body).includes("fixture-secret"),false);
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:'{"steps":["hosting_resources","hosting_version"]}'}]}}]}));
    };
    assert.deepEqual(await selectWithGemini({goal,catalog},{fetchImpl,env:{GEMINI_API_KEY:"fixture-secret"}}),{steps:["hosting_resources","hosting_version"]});
    await assert.rejects(selectWithGemini({goal:"api_key=secret",catalog},{fetchImpl,env:{GEMINI_API_KEY:"fixture-secret"}}),/invalid_goal/);
    assert.equal(calls,1);
});
test("natural plan waits for confirmation and rechecks availability after selection",async()=>{
    const f=fixture(),p=createDiagnosticPlanner(ctx(),{registry:f.registry,selectTools:async input=>{
        assert.equal(input.goal,goal);
        return {steps:["hosting_resources","hosting_version"]};
    }});
    const a=await p.prepareNatural(ctx(),goal);
    assert.equal(f.calls.length,0);
    const result=await p.confirm(ctx("confirmar diagnostico "+a.id),a.id);
    assert.equal(result.status,"completed");
    assert.deepEqual(f.calls.map(c=>c.args),[["resources"],["version"]]);
    const b=await p.prepareNatural(ctx(),goal);
    f.loader.delete("devhost");
    assert.equal((await p.confirm(ctx("confirmar diagnostico "+b.id),b.id)).status,"interrupted");
    assert.equal(f.calls.length,2);
});
test("invalid model plans and overlapping requests never dispatch tools",async()=>{
    const f=fixture();let release;
    const waiting=new Promise(r=>{release=r;});
    const p=createDiagnosticPlanner(ctx(),{registry:f.registry,selectTools:async()=>waiting});
    const first=p.prepareNatural(ctx(),goal);
    await assert.rejects(p.prepareNatural(ctx(),goal),/busy/);
    release({steps:["execute_shell"]});
    await assert.rejects(first,/invalid_selection/);
    assert.equal(p.status(ctx()),null);
    assert.equal(f.calls.length,0);
    assert.equal(p.prepare(ctx(),"diagnóstico do ping").steps.length,2);
});
test("console uses local profiles first and previews AI-selected arguments before executing",async()=>{
    const f=fixture();let selections=0;
    const router=createConsoleRouter({enabled:true,diagnosticRegistry:f.registry,selectDiagnosticTools:async()=>{selections++;return {steps:["hosting_resources","hosting_version"]};}});
    try{
        await router.handle(ctx("7console shell on"));
        const local=await router.handle(ctx("\\ agent plan diagnóstico do ping"));
        const localId=/confirmar diagnostico ([a-f0-9]{32})/.exec(local.text)[1];
        await router.handle(ctx("\\ agent cancel "+localId));
        assert.equal(selections,0);
        const natural=await router.handle(ctx("\\ agent plan "+goal));
        assert.match(natural.text,/query_hosting: resources/);
        assert.match(natural.text,/query_hosting: version/);
        assert.equal(selections,1);assert.equal(f.calls.length,0);
        const id=/confirmar diagnostico ([a-f0-9]{32})/.exec(natural.text)[1];
        assert.match((await router.handle(ctx("confirmar diagnostico "+id))).text,/Diagnóstico concluído/);
        assert.equal(f.calls.length,2);
    }finally{await router.handle(ctx("7console close"));}
});
