"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {projectContext}=require("../src/utils/aiProjectContext");
const {generateDraft}=require("../src/utils/aiDraftAgent");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const root=path.resolve(__dirname,"..");
test("reviewed contract is consistent with actual project files and lockfile",()=>{
    const p=projectContext();
    assert.equal(p.moduleSystem,require("../package.json").type==="commonjs"?"CommonJS":"unknown");
    assert.equal(p.dependencies.baileys.lockedVersion,require("../package-lock.json").packages["node_modules/@whiskeysockets/baileys"].version);
    for(const file of p.evidence)assert.ok(fs.existsSync(path.join(root,file)));
    const loader=fs.readFileSync(path.join(root,"src/core/loader.js"),"utf8");
    assert.match(loader,/Array\.isArray\(comando\.name\)/);
    assert.match(loader,/comando\.category = categoria/);
    const handler=fs.readFileSync(path.join(root,"src/core/handler.js"),"utf8");
    for(const key of Object.keys(p.commandContract.context))assert.match(handler,new RegExp("\\b"+key+"\\s*[:(]"));
});
test("provider receives reviewed metadata only, not raw source files or full manifest",async()=>{
    await generateDraft({task:"Crie uma resposta",name:"src/commands/member/exemplo.js",source:""},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
        const req=JSON.parse(opts.body);
        const data=JSON.parse(req.contents[0].parts[0].text);
        assert.deepEqual(data.project,projectContext());
        assert.deepEqual(Object.keys(data).sort(),["name","project","source","task"]);
        assert.equal(data.source,"");
        assert.equal(data.project.dependencies.baileys.package,"@whiskeysockets/baileys");
        assert.equal(req.tools,undefined);
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({source:"module.exports={};",summary:"fixture"})}]}}]}));
    }});
});
test("group owner can consult context from enabled console without a model call",async()=>{
    const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";let seq=0;
    const ctx=text=>({chat,sender,sessionId:"context-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text});
    const router=createConsoleRouter({enabled:true,generateCode:async()=>{throw Error("unexpected");}});
    try{
        await router.handle(ctx("7console shell on"));
        const r=await router.handle(ctx("\\ ai context"));
        assert.match(r.text,/CommonJS/);
        assert.ok(r.text.includes("Baileys "+require("../package-lock.json").packages["node_modules/@whiskeysockets/baileys"].version+" (lockfile)"));
        assert.match(r.text,/ctx\.prefix/);
    }finally{await router.handle(ctx("7console close"));}
});
