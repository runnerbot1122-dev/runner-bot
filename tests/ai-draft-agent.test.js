"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createDraftAgent,generateDraft}=require("../src/utils/aiDraftAgent");
const {createFileManager}=require("../src/utils/aiFileManager");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net",name="src/commands/member/example.js";
let seq=0;
const ctx=(text="",changes={})=>({chat,sender,sessionId:"test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text,...changes});
const generate=async()=>({source:"module.exports=42;",summary:"Novo rascunho."});
test("agent checks syntax and requires owner approval before writing group draft",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        const agent=createDraftAgent(base,{manager,generate});
        const p=await agent.propose(ctx(),{mode:"new",name,task:"Crie exemplo"});
        assert.equal(p.syntax,"passed");assert.equal(p.applied,false);assert.deepEqual(await manager.list(),[]);
        assert.equal(agent.review(ctx(),p.id).source,"module.exports=42;");
        await assert.rejects(agent.confirm(ctx("confirmar alteracao "+p.id,{sessionId:"other"}),p.id),/forbidden/);
        await assert.rejects(agent.confirm(ctx("confirmar alteracao "+p.id,{isOwner:false}),p.id),/forbidden/);
        const r=await agent.confirm(ctx("confirmar alteracao "+p.id),p.id);
        assert.equal(r.hash,p.hash);assert.equal((await manager.read(name)).source,"module.exports=42;");
        await assert.rejects(agent.confirm(ctx("confirmar alteracao "+p.id),p.id),/invalid_confirmation/);
    }finally{await manager.close();}
});
test("invalid generation and stale edit cannot overwrite a draft",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        await manager.create(name,"module.exports=1;");
        const broken=createDraftAgent(base,{manager,generate:async()=>({source:"module.exports = ;",summary:"erro"})});
        await assert.rejects(broken.propose(ctx(),{mode:"edit",name,task:"Altere"}),/syntax_failed/);
        assert.equal((await manager.read(name)).source,"module.exports=1;");
        const agent=createDraftAgent(base,{manager,generate});
        const p=await agent.propose(ctx(),{mode:"edit",name,task:"Altere"});
        await manager.edit(name,(await manager.read(name)).currentHash,"module.exports=2;");
        await assert.rejects(agent.confirm(ctx("confirmar alteracao "+p.id),p.id),/edit_conflict/);
        assert.equal((await manager.read(name)).source,"module.exports=2;");
    }finally{await manager.close();}
});
test("provider response uses bounded structured generation without execution tools",async()=>{
    const r=await generateDraft({task:"Crie exemplo",name,source:""},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
        assert.equal(new URL(url).hostname,"generativelanguage.googleapis.com");
        assert.equal(new URL(url).pathname,"/v1beta/models/gemini-3.5-flash-lite:generateContent");
        const body=JSON.parse(opts.body);assert.equal(body.tools,undefined);
        assert.equal(body.generationConfig.responseMimeType,"application/json");
        assert.equal(body.generationConfig.temperature,undefined);
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(await generate())}]}}]}));
    }});
    assert.equal(r.source,"module.exports=42;");
});
test("group console connects model draft to existing workspace and review",async()=>{
    const r=createConsoleRouter({enabled:true,generateCode:generate});
    try{
        await r.handle(ctx("7console shell on"));
        const p=await r.handle(ctx("\\ ai new "+name+"\nCrie exemplo"));
        const id=/confirmar alteracao ([a-f0-9]{32})/.exec(p.text)[1];
        assert.match((await r.handle(ctx("\\ ls"))).text,/workspace vazio/);
        assert.match((await r.handle(ctx("\\ ai review "+id+" 1"))).text,/module.exports=42/);
        assert.match((await r.handle(ctx("confirmar alteracao "+id))).text,/Rascunho atualizado/);
        assert.match((await r.handle(ctx("\\ cat "+name))).text,/module.exports=42/);
    }finally{await r.handle(ctx("7console close"));}
});

test("provider failures are classified without exposing response bodies",async()=>{
    for(const [status,code] of [[400,"provider_bad_request"],[401,"provider_auth"],[403,"provider_auth"],[404,"provider_model"],[429,"provider_rate_limit"],[503,"provider_unavailable"]]){
        await assert.rejects(generateDraft({task:"fixture",name,source:""},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async()=>new Response("secret marker",{status})}),e=>e.message===code);
    }
    await assert.rejects(generateDraft({task:"fixture",name,source:""},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async()=>{throw Error("secret marker");}}),e=>e.message==="provider_network");
});
test("console exposes a safe provider code rather than raw exception text",async()=>{
    for(const [failure,expected] of [["provider_rate_limit","provider_rate_limit"],["secret marker","unexpected"]]){
        const r=createConsoleRouter({enabled:true,generateCode:async()=>{throw Error(failure);}});
        try{
            await r.handle(ctx("7console shell on"));
            const result=await r.handle(ctx("\\ ai new "+name+"\nCrie exemplo"));
            assert.ok(result.text.includes("["+expected+"]"));
            assert.ok(!result.text.includes("secret marker"));
        }finally{await r.handle(ctx("7console close"));}
    }
});

test("developer model override is independent of chatbot model",async()=>{
    const r=await generateDraft({task:"fixture",name,source:""},{env:{GEMINI_API_KEY:"fixture",GEMINI_MODEL:"gemini-2.5-flash",BOT_DEV_GEMINI_MODEL:"gemini-3.8-flash"},fetchImpl:async(url)=>{
        assert.equal(new URL(url).pathname,"/v1beta/models/gemini-3.8-flash:generateContent");
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(await generate())}]}}]}));
    }});
    assert.equal(r.source,"module.exports=42;");
});
