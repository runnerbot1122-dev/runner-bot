"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createDraftAgent}=require("../src/utils/aiDraftAgent");
const {createFileManager}=require("../src/utils/aiFileManager");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net",name="src/commands/member/repairfixture.js";
let seq=0;
const ctx=(text="",changes={})=>({chat,sender,sessionId:"repair-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text,...changes});
const original='module.exports={name:"repairfixture",execute:async ctx=>{ctx.reply("ok");}};';
const corrected='module.exports={name:"repairfixture",execute:async ctx=>{await ctx.reply("ok");}};';
test("repair receives actual diagnostics and preserves original until confirmation",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        await manager.create(name,original);
        const agent=createDraftAgent(base,{manager,generate:async input=>{
            assert.equal(input.source,original);
            assert.equal(input.repair.syntax,"passed");
            assert.ok(input.repair.findings.some(f=>f.code==="reply_not_awaited"));
            return {source:corrected,summary:"Aguarda resposta."};
        }});
        const p=await agent.propose(ctx(),{mode:"fix",name,task:"Corrija alertas."});
        assert.equal(p.repair.beforeFindings,1);
        assert.equal(p.repair.afterFindings,0);
        assert.equal(p.repair.functionalTests,false);
        assert.equal((await manager.read(name)).source,original);
        await assert.rejects(agent.confirm(ctx("confirmar alteracao "+p.id,{sessionId:"other"}),p.id),/forbidden/);
        await agent.confirm(ctx("confirmar alteracao "+p.id),p.id);
        assert.equal((await manager.read(name)).source,corrected);
    }finally{await manager.close();}
});
test("confirmed syntax failure can be repaired in a new draft",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        await manager.create(name,"module.exports = ;");
        const agent=createDraftAgent(base,{manager,generate:async input=>{
            assert.equal(input.repair.syntax,"failed");
            assert.ok(input.repair.findings.some(f=>f.code==="node_syntax_error"));
            return {source:corrected,summary:"Corrige sintaxe."};
        }});
        const p=await agent.propose(ctx(),{mode:"fix",name,task:"Corrija sintaxe."});
        assert.equal(p.repair.beforeSyntax,"failed");
        assert.equal(p.repair.afterSyntax,"passed");
        assert.ok(agent.cancel(ctx(),p.id));
        assert.equal((await manager.read(name)).source,"module.exports = ;");
    }finally{await manager.close();}
});
test("rejects unchanged diagnostics, regressions and repair without findings",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        await manager.create(name,original);
        for(const [source,error] of [[original+"\n",/repair_no_improvement/],[corrected.replace('await ctx.reply','await ctx.unknown'),/repair_regression/],["module.exports = ;",/syntax_failed/]]){
            const agent=createDraftAgent(base,{manager,generate:async()=>({source,summary:"Fixture"})});
            await assert.rejects(agent.propose(ctx(),{mode:"fix",name,task:"Corrija."}),error);
            assert.equal((await manager.read(name)).source,original);
        }
        await manager.edit(name,(await manager.read(name)).currentHash,corrected);
        const agent=createDraftAgent(base,{manager,generate:async()=>{throw Error("must_not_generate");}});
        await assert.rejects(agent.propose(ctx(),{mode:"fix",name,task:"Corrija."}),/repair_no_findings/);
    }finally{await manager.close();}
});
test("group console repairs existing draft and reports before-after diagnostics",async()=>{
    const r=createConsoleRouter({enabled:true,generateCode:async()=>({source:corrected,summary:"Aguarda resposta."})});
    try{
        await r.handle(ctx("7console shell on"));
        await r.handle(ctx("\\ new "+name+"\n"+original));
        const p=await r.handle(ctx("\\ ai fix "+name));
        assert.match(p.text,/alertas\/erros: 1 → 0/);
        const id=/confirmar alteracao ([a-f0-9]{32})/.exec(p.text)[1];
        assert.match((await r.handle(ctx("\\ cat "+name))).text,/ctx.reply/);
        assert.match((await r.handle(ctx("confirmar alteracao "+id))).text,/Rascunho atualizado/);
        assert.match((await r.handle(ctx("\\ cat "+name))).text,/await ctx.reply/);
        assert.match((await r.handle(ctx("\\ ai fix "+name))).text,/Nenhum problema detectado/);
    }finally{await r.handle(ctx("7console close"));}
});
