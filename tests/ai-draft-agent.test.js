"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createDraftAgent,generateDraft,inspectProvider}=require("../src/utils/aiDraftAgent");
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
    for(const [status,code] of [[400,"provider_bad_request"],[401,"provider_auth"],[403,"provider_auth"],[404,"provider_model"],[429,"provider_rate_limit"],[500,"provider_http_500"],[502,"provider_http_502"],[503,"provider_http_503"],[504,"provider_http_504"]]){
        await assert.rejects(generateDraft({task:"fixture",name,source:""},{env:{GEMINI_API_KEY:"fixture"},delay:async()=>{},fetchImpl:async()=>new Response("secret marker",{status})}),e=>e.message===code);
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

test("transient HTTP failure retries once with the same model and shared deadline",async()=>{
    const requests=[],delays=[];
    const r=await generateDraft({task:"fixture",name,source:""},{env:{GEMINI_API_KEY:"fixture"},delay:async ms=>delays.push(ms),fetchImpl:async(url,opts)=>{
        requests.push({url,signal:opts.signal,body:opts.body});
        if(requests.length===1)return new Response("unavailable",{status:503});
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(await generate())}]}}]}));
    }});
    assert.equal(r.source,"module.exports=42;");
    assert.equal(requests.length,2);
    assert.equal(requests[0].url,requests[1].url);
    assert.equal(requests[0].signal,requests[1].signal);
    assert.equal(requests[0].body,requests[1].body);
    assert.deepEqual(delays,[1200]);
    let calls=0;
    await assert.rejects(generateDraft({task:"fixture",name,source:""},{env:{GEMINI_API_KEY:"fixture"},delay:async()=>{},fetchImpl:async()=>{calls++;return new Response("unavailable",{status:503});}}),/provider_http_503/);
    assert.equal(calls,2);
    calls=0;
    await assert.rejects(generateDraft({task:"fixture",name,source:""},{env:{GEMINI_API_KEY:"fixture"},delay:async()=>{throw Error("must not retry");},fetchImpl:async()=>{calls++;return new Response("quota",{status:429});}}),/provider_rate_limit/);
    assert.equal(calls,1);
});
test("catalog diagnostic is a bounded GET and returns only reviewed names",async()=>{
    const r=await inspectProvider({env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
        assert.equal(opts.method,"GET");assert.equal(opts.body,undefined);assert.equal(opts.headers["x-goog-api-key"],"fixture");
        assert.equal(new URL(url).pathname,"/v1beta/models");assert.ok(!url.includes("fixture"));
        return new Response(JSON.stringify({models:[
            {name:"models/gemini-3.5-flash-lite",supportedGenerationMethods:["generateContent"]},
            {name:"models/gemini-3.8-flash",supportedGenerationMethods:["generateContent"]},
            {name:"models/gemini-3.6-flash",supportedGenerationMethods:["embedContent"]},
            {name:"models/private-marker",supportedGenerationMethods:["generateContent"]}
        ],nextPageToken:"fixture-token"}));
    }});
    assert.deepEqual(r,{model:"gemini-3.5-flash-lite",listed:true,available:["gemini-3.5-flash-lite","gemini-3.8-flash"],partial:true});
});
test("provider catalog console remains private and rate limited",async()=>{
    let calls=0;
    const r=createConsoleRouter({enabled:true,generateCode:generate,probeProvider:async()=>{calls++;return {model:"gemini-3.5-flash-lite",listed:true,available:["gemini-3.5-flash-lite"],partial:false};}});
    const pv=text=>ctx(text,{chat:sender,isGroup:false,message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}}});
    try{
        await r.handle(ctx("7console shell on"));
        assert.match((await r.handle(ctx("\\ ai provider"))).text,/somente no privado/);
        assert.equal(calls,0);
        await r.handle(pv("7console shell on"));
        assert.match((await r.handle(pv("\\ ai provider"))).text,/catálogo HTTP 200/);
        assert.match((await r.handle(pv("\\ ai provider"))).text,/uma por minuto/);
        assert.equal(calls,1);
    }finally{await r.handle(pv("7console close"));await r.handle(ctx("7console close"));}
});
