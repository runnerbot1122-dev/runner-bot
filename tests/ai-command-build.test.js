"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createDraftAgent}=require("../src/utils/aiDraftAgent");
const {createFileManager}=require("../src/utils/aiFileManager");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const {decodeTest}=require("../src/utils/aiCommandTest");
const name="src/commands/member/buildfixture.js",chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";
const good='module.exports={name:"buildfixture",description:"Echo",execute:async ctx=>{await ctx.reply(ctx.args[0]);}};';
const bad='module.exports={name:"buildfixture",description:"Echo",execute:async ctx=>{await ctx.reply("wrong");}};';
const cases=[{args:["hello"],expected:"hello"}];
let seq=0;
const ctx=(text="",changes={})=>({chat,sender,sessionId:"build-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text,...changes});
const run=async d=>{const passed=decodeTest(d.source).source===good;return {hash:d.hash,status:passed?"passed":"failed",exitCode:passed?0:1,output:"fixture"};};
test("build repairs a failed initial candidate, retains cases, and waits for approval",async()=>{
    const base=ctx(),manager=await createFileManager(base),requests=[];
    try{
        const agent=createDraftAgent(base,{manager,runDraft:async d=>{requests.push(decodeTest(d.source));return run(d);},generate:async input=>{
            assert.deepEqual(input.functional.cases,cases);
            if(input.source){assert.equal(input.functional.feedback,"reply_cases_failed");return {source:good,summary:"Corrected"};}
            return {source:bad,summary:"Initial"};
        }});
        const p=await agent.propose(ctx(),{mode:"build",name,task:"Echo",cases});
        assert.equal(p.functional.attempts,2);
        assert.equal(p.functional.sourceHash,p.hash);
        assert.deepEqual(requests,[{source:bad,cases},{source:good,cases}]);
        assert.deepEqual(await manager.list(),[]);
        await assert.rejects(agent.confirm(ctx("confirmar alteracao "+p.id,{sessionId:"other"}),p.id),/forbidden/);
        await agent.confirm(ctx("confirmar alteracao "+p.id),p.id);
        assert.equal((await manager.read(name)).source,good);
    }finally{await manager.close();}
});
test("failed builds are bounded and cannot create files; existing paths are rejected",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    let attempts=0;
    try{
        const agent=createDraftAgent(base,{manager,runDraft:run,generate:async()=>{attempts++;return {source:bad,summary:"Fixture"};}});
        await assert.rejects(agent.propose(ctx(),{mode:"build",name:"src/commands/member/ping.js",task:"Echo",cases}),/command_path_exists/);
        assert.equal(attempts,0);
        await assert.rejects(agent.propose(ctx(),{mode:"build",name,task:"Echo",cases}),/build_(?:cases|contract|review|syntax)_failed/);
        assert.equal(attempts,2);
        assert.deepEqual(await manager.list(),[]);
    }finally{await manager.close();}
});
test("name mismatch and unreviewed structure cannot reach the worker",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        for(const source of [good.replace('name:"buildfixture"','name:"other"'),good.replace("await ctx.reply","await ctx.unknown")]){
            const agent=createDraftAgent(base,{manager,runDraft:async()=>{throw Error("must_not_run");},generate:async()=>({source,summary:"Fixture"})});
            await assert.rejects(agent.propose(ctx(),{mode:"build",name,task:"Echo",cases}),/build_(?:cases|contract|review|syntax)_failed/);
        }
        assert.deepEqual(await manager.list(),[]);
    }finally{await manager.close();}
});
test("group console supports one-request build and separate review",async()=>{
    const router=createConsoleRouter({enabled:true,generateCode:async()=>({source:good,summary:"Fixture"}),runDraft:run});
    try{
        await router.handle(ctx("7console shell on"));
        const p=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Echo",cases})));
        assert.match(p.text,/Teste funcional: passed/);
        const id=/confirmar alteracao ([a-f0-9]{32})/.exec(p.text)[1];
        assert.match((await router.handle(ctx("confirmar alteracao "+id))).text,/Rascunho atualizado/);
        assert.match((await router.handle(ctx("\\ cat "+name))).text,/ctx.args/);
    }finally{await router.handle(ctx("7console close"));}
});

test("direct build saves tested drafts without a confirmation or pending proposal",async()=>{
    const router=createConsoleRouter({enabled:true,autoApplyDrafts:true,generateCode:async()=>({source:good,summary:"Fixture"}),runDraft:run});
    const pv=text=>ctx(text,{chat:sender,isGroup:false,message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}}});
    try{
        for(const make of [ctx,pv]){
            await router.handle(make("7console shell on"));
            const request=make("\\ ai build "+name+"\n"+JSON.stringify({task:"Echo",cases}));
            const p=await router.handle(request);
            assert.match(p.text,/Rascunho criado/);
            assert.match(p.text,/Testes funcionais: passed/);
            assert.match(p.text,/Nenhuma alteração na produção/);
            assert.doesNotMatch(p.text,/confirmar alteracao|[a-f0-9]{32}/);
            assert.match((await router.handle(make("\\ cat "+name))).text,/ctx.args/);
            assert.equal((await router.handle(request)).text,undefined);
            await router.handle(make("7console close"));
        }
    }finally{await router.handle(ctx("7console close"));await router.handle(pv("7console close"));}
});
test("direct mode never saves a failed build and rejects another owner scope",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        const agent=createDraftAgent(base,{manager,autoApplyDrafts:true,runDraft:run,generate:async()=>({source:bad,summary:"Fixture"})});
        await assert.rejects(agent.propose(ctx("",{sessionId:"other"}),{mode:"build",name,task:"Echo",cases}),/forbidden/);
        await assert.rejects(agent.propose(ctx(),{mode:"build",name,task:"Echo",cases}),/build_cases_failed/);
        assert.deepEqual(await manager.list(),[]);
        const editor=createDraftAgent(base,{manager,autoApplyDrafts:true,generate:async()=>({source:good,summary:"Fixture"})});
        const result=await editor.propose(ctx(),{mode:"new",name,task:"Echo"});
        assert.equal(result.applied,true);
        assert.equal((await manager.read(name)).source,good);
        assert.throws(()=>editor.review(ctx(),result.id),/unknown_proposal/);
        const broken=createDraftAgent(base,{manager,autoApplyDrafts:true,generate:async()=>({source:"module.exports = ;",summary:"Invalid"})});
        await assert.rejects(broken.propose(ctx(),{mode:"edit",name,task:"Change"}),/syntax_failed/);
        assert.equal((await manager.read(name)).source,good);
        const edited=createDraftAgent(base,{manager,autoApplyDrafts:true,generate:async()=>({source:bad,summary:"Change"})});
        assert.equal((await edited.propose(ctx(),{mode:"edit",name,task:"Change"})).applied,true);
        assert.equal((await manager.read(name)).source,bad);
    }finally{await manager.close();}
});

test("automatic cases are planned independently before generation and preserved across repair",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    const plan=[{args:["hello"],expected:"hello"},{args:["world"],expected:"world"}],events=[];
    try{
        let generations=0;
        const agent=createDraftAgent(base,{manager,autoApplyDrafts:true,
            planCases:async input=>{events.push("plan");assert.deepEqual(input,{task:"Echo input",name});return structuredClone(plan);},
            generate:async input=>{events.push("generate");assert.deepEqual(input.functional.cases,plan);input.functional.cases[0].expected="tampered";return {source:++generations===1?bad:good,summary:"Fixture"};},
            runDraft:async draft=>{events.push("test");assert.deepEqual(decodeTest(draft.source).cases,plan);return run(draft);}
        });
        const p=await agent.propose(ctx(),{mode:"build",name,task:"Echo input",autoCases:true});
        assert.equal(p.applied,true);
        assert.equal(p.functional.casesSource,"ai");
        assert.equal(p.functional.caseCount,2);
        assert.deepEqual(events,["plan","generate","test","generate","test"]);
        assert.equal((await manager.read(name)).source,good);
    }finally{await manager.close();}
});
test("invalid automatic test plans cannot trigger code generation or save a draft",async()=>{
    const base=ctx(),manager=await createFileManager(base);
    try{
        for(const plan of [[],[{args:[],expected:"one"}],[{args:["a"],expected:"one"},{args:["a"],expected:"two"}]]){
            const agent=createDraftAgent(base,{manager,autoApplyDrafts:true,planCases:async()=>plan,generate:async()=>{throw Error("must_not_generate");},runDraft:run});
            await assert.rejects(agent.propose(ctx(),{mode:"build",name,task:"Echo",autoCases:true}),/test_plan_invalid/);
        }
        assert.deepEqual(await manager.list(),[]);
    }finally{await manager.close();}
});
test("automatic cases work in group console without confirmation and label AI coverage",async()=>{
    const plan=[{args:["hello"],expected:"hello"},{args:["world"],expected:"world"}];
    const router=createConsoleRouter({enabled:true,autoApplyDrafts:true,planCases:async()=>plan,generateCode:async()=>({source:good,summary:"Fixture"}),runDraft:run});
    try{
        await router.handle(ctx("7console shell on"));
        const p=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Echo",autoCases:true})));
        assert.match(p.text,/Rascunho criado/);
        assert.match(p.text,/Testes funcionais: passed \(2 casos\)/);
        assert.match(p.text,/Casos planejados pela IA/);
        assert.doesNotMatch(p.text,/confirmar alteracao/);
        assert.match((await router.handle(ctx("\\ cat "+name))).text,/ctx.args/);
    }finally{await router.handle(ctx("7console close"));}
});

test("natural draft follow-ups use scoped saved source and run previews without confirmations",async()=>{
    const {parseNaturalDeveloper:parse}=require("../src/utils/aiNaturalDeveloper");
    const {createHash}=require("node:crypto");
    const changed=good.replace("await ctx.reply(ctx.args[0]);","await ctx.reply(ctx.args[0].toUpperCase());");
    const events=[];
    const router=createConsoleRouter({enabled:true,autoApplyDrafts:true,generateCode:async input=>({source:input.source?changed:good,summary:"Fixture"}),runDraft:async d=>{
        events.push(d.language);
        if(d.language==="command_test")return run(d);
        assert.equal(d.language,"javascript_async");
        assert.equal(d.hash,createHash("sha256").update(d.source).digest("hex"));
        // Only execute the hardcoded trusted test fixture here; production uses the sandbox.
        const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
        const result=await new AsyncFunction(d.source)();
        return {hash:d.hash,status:"passed",exitCode:0,output:result};
    }});
    const natural=async text=>router.handle(ctx(parse(text).command));
    const other=text=>ctx(text,{sessionId:"unrelated"});
    try{
        await router.handle(ctx("7console shell on"));
        assert.match((await natural("agora envie o código do comando criado")).text,/Ainda não há/);
        const p=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Echo",cases})));
        assert.match(p.text,/Rascunho criado/);
        const code=await natural("agora envie o código do comando criado");
        assert.ok(code.text.includes(good));
        assert.match(code.text,/\$buildfixture <argumentos>/);
        const preview=await natural("Testa esse comando usando o número 15");
        assert.equal(preview.text,"15");
        const manual=await router.handle(ctx("$buildfixture hello"));
        assert.equal(manual.text,"hello");
        const edit=await natural("Altera a resposta dele para letras maiúsculas");
        assert.match(edit.text,/Rascunho atualizado/);
        assert.match(edit.text,/Testes funcionais: não executados/);
        assert.equal((await natural("Testa novamente")).text,"HELLO");
        assert.ok((await natural("Me envia o código atualizado")).text.includes(changed));
        assert.equal((await natural("Testa ele com hello")).text,"HELLO");
        await router.handle(other("7console shell on"));
        assert.match((await router.handle(other("\\ ai last-code"))).text,/Ainda não há/);
        assert.match((await router.handle(other("$buildfixture hello"))).text,/não encontrado/);
        await router.handle(ctx("7console shell off"));
        await router.handle(ctx("7console shell on"));
        assert.match((await natural("Manda o código completo")).text,/Ainda não há/);
        assert.deepEqual(events,["command_test","javascript_async","javascript_async","javascript_async","javascript_async"]);
    }finally{await router.handle(other("7console close"));await router.handle(ctx("7console close"));}
});
test("preview rejects invalid scope, integrity and argument limits",async()=>{
    const {makePreview,previewDraft}=require("../src/utils/aiDraftPreview");
    const {createHash}=require("node:crypto");
    const entry={source:good,originalHash:null,currentHash:createHash("sha256").update(good).digest("hex")};
    assert.throws(()=>makePreview({...entry,originalHash:"existing"},["1"]),/preview_invalid_source/);
    assert.throws(()=>makePreview({...entry,currentHash:"incorrect"},["1"]),/preview_invalid_source/);
    assert.throws(()=>makePreview(entry,Array(9).fill("1")),/preview_invalid_args/);
    assert.throws(()=>makePreview(entry,[1]),/preview_invalid_args/);
    await assert.rejects(previewDraft(entry,["1"],async()=>({hash:"wrong",status:"passed",exitCode:0,output:"fake"})),/unconfirmed_result/);
});

test("pasted CommonJS commands parse explicit args or empty args without changing normal JavaScript",()=>{
    const {isPastedCommand,parsePastedCommand}=require("../src/utils/aiDraftPreview");
    const {requestKind}=require("../src/utils/aiConsoleRouter");
    const {parseConsole}=require("../src/utils/aiDeveloperConsole");
    for(const prefix of ["$","$ ","$\n"]){
        const p=parsePastedCommand(prefix+good);
        assert.deepEqual(p.args,[]);
        assert.equal(p.entry.source,good);
        assert.equal(requestKind(ctx(prefix+good)).kind,"pasted_command");
    }
    assert.equal(parsePastedCommand('$"use strict";\n'+good).entry.source,'"use strict";\n'+good);
    assert.deepEqual(parsePastedCommand('$args ["hello world","15"]\n'+good).args,["hello world","15"]);
    for(const invalid of ['$args nope\n'+good,'$args [15]\n'+good,'$args ["15"]','$args\n'+good]){
        assert.equal(isPastedCommand(invalid),true);
        assert.throws(()=>parsePastedCommand(invalid),/preview_invalid_args/);
    }
    assert.equal(requestKind(ctx("$buildfixture hello")).kind,"draft_alias");
    assert.equal(requestKind(ctx("$console.log(15 * 3)")).kind,"runtime");
    assert.equal(parseConsole("$console.log(15 * 3)").source,"console.log(15 * 3)");
    assert.equal(isPastedCommand('$const x=1; console.log(x)'),false);
});
test("pasted command previews execute only in the worker, never save or invoke the live bridge",async()=>{
    const {createHash}=require("node:crypto");
    let runs=0,live=0;
    const router=createConsoleRouter({enabled:true,directGroupRuntime:true,directPrivateRuntime:true,enableBridge:true,runDraft:async d=>{
        runs++;
        assert.equal(d.language,"javascript_async");
        assert.equal(d.hash,createHash("sha256").update(d.source).digest("hex"));
        // Trusted, hardcoded arithmetic fixture only. Production transfers source to a sandbox.
        const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
        const output=await new AsyncFunction(d.source)();
        return {hash:d.hash,status:"passed",exitCode:0,output};
    }});
    const fixture='module.exports={name:"triplo",execute:async ctx=>{await ctx.reply(String(Number(ctx.args[0]||0)*3));}};';
    const group=text=>ctx(text,{sock:{sendMessage:async()=>{live++;}}});
    const pv=text=>ctx(text,{chat:sender,isGroup:false,message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},sock:{sendMessage:async()=>{live++;}}});
    try{
        for(const make of [group,pv]){
            await router.handle(make("7console shell on"));
            const input=make('$args ["15"]\n'+fixture);
            const r=await router.handle(input);
            assert.equal(r.text,"45");
            assert.doesNotMatch(r.text,/confirmar/);
            assert.equal((await router.handle(input)).text,undefined);
            assert.equal((await router.handle(make("$"+fixture))).text,"0");
            assert.match((await router.handle(make('$args [15]\n'+fixture))).text,/Argumentos inválidos/);
            assert.match((await router.handle(make("$module.exports = ;"))).text,/Sintaxe inválida/);
            assert.match((await router.handle(make("\\ ls"))).text,/workspace vazio/);
            assert.match((await router.handle(make("$triplo 15"))).text,/não encontrado/);
            await router.handle(make("7console close"));
        }
        assert.equal((await router.handle({...group('$args ["15"]\n'+fixture),isOwner:false})).handled,false);
        assert.equal(runs,4);
        assert.equal(live,0);
    }finally{await router.handle(group("7console close"));await router.handle(pv("7console close"));}
});
test("pasted code cannot bypass the isolated runtime opt-in",async()=>{
    const router=createConsoleRouter({enabled:true,runDraft:async()=>{throw Error("must_not_run");}});
    try{
        await router.handle(ctx("7console shell on"));
        assert.match((await router.handle(ctx("$"+good))).text,/Prévia isolada direta indisponível/);
    }finally{await router.handle(ctx("7console close"));}
});

test("command output is concise and unwraps only complete successful reply arrays",()=>{
    const {formatPreviewOutput:format}=require("../src/utils/aiDraftPreview");
    const ok=output=>({status:"passed",output,truncated:false});
    assert.equal(format(ok('["45"]')),"45");
    assert.equal(format(ok('["Funcionou!"]')),"Funcionou!");
    assert.equal(format(ok('["primeira","segunda"]')),"primeira\nsegunda");
    assert.equal(format(ok('["linha 1\\nlinha 2"]')),"linha 1\nlinha 2");
    assert.equal(format(ok('["a\\u0000b"]')),"a\\u0000b");
    assert.equal(format(ok("[]")),"(sem resposta)");
    assert.match(format(ok('[""]')),/sem resposta/);
    assert.match(format(ok('{"reply":"45"}')),/Não foi possível/);
    assert.match(format(ok('[45]')),/Não foi possível/);
    assert.match(format({...ok('["45"]'),truncated:true}),/limite/);
    assert.equal(format({status:"failed",label:"Erro na execução do código",output:"private diagnostic",truncated:false}),"Erro na execução do código");
    assert.equal(format({status:"timeout",label:"Limite de tempo excedido",output:"",truncated:false}),"Limite de tempo excedido");
});

test("auto activation handles compact JS, Python and pasted commands from a closed console",async()=>{
    const {parseConsole}=require("../src/utils/aiDeveloperConsole");
    const {requestKind}=require("../src/utils/aiConsoleRouter");
    const calls=[];
    const router=createConsoleRouter({enabled:true,autoActivate:true,directPrivateRuntime:true,directGroupRuntime:true,runDraft:async d=>{
        calls.push(d.language);
        const output=d.language==="python"?"45":d.source.includes("__draftModule")?'["hello"]':"45";
        return {hash:d.hash,status:"passed",exitCode:0,output};
    }});
    const pv=text=>ctx(text,{chat:sender,isGroup:false,message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}}});
    try{
        assert.deepEqual(parseConsole("~print(15*3)"),{language:"python",source:"print(15*3)"});
        assert.equal(requestKind(ctx("~oi")),null);
        const direct=ctx("$console.log(15*3)");
        assert.equal((await router.handle(direct)).text,"45");
        assert.equal((await router.handle(direct)).text,undefined);
        assert.equal((await router.handle(ctx("~print(15*3)"))).text,"45");
        assert.equal((await router.handle(pv("~print(15*3)"))).text,"45");
        assert.equal((await router.handle(pv('$args ["hello"]\n'+good))).text,"hello");
        assert.equal((await router.handle(pv("7console close"))).handled,true);
        assert.equal((await router.handle(pv("$console.log(15*3)"))).text,"45");
        assert.equal((await router.handle({...ctx("~print(1)"),isOwner:false})).handled,false);
        assert.deepEqual(calls,["javascript_async","python","python","javascript_async","javascript_async"]);
    }finally{await router.handle(ctx("7console close"));await router.handle(pv("7console close"));}
});
test("automatic draft workspace creation supports first natural build and subsequent preview",async()=>{
    const {parseNaturalDeveloper:parse}=require("../src/utils/aiNaturalDeveloper");
    const plan=[{args:["hello"],expected:"hello"},{args:["world"],expected:"world"}];
    const router=createConsoleRouter({enabled:true,autoActivate:true,autoApplyDrafts:true,directGroupRuntime:true,planCases:async()=>plan,generateCode:async()=>({source:good,summary:"Fixture"}),runDraft:async d=>d.language==="command_test"?run(d):{hash:d.hash,status:"passed",exitCode:0,output:'["hello"]'}});
    try{
        const p=await router.handle(ctx(parse("Cria um comando buildfixture que repita o argumento").command));
        assert.match(p.text,/Rascunho criado/);
        assert.ok((await router.handle(ctx(parse("Manda o código completo").command))).text.includes(good));
        assert.equal((await router.handle(ctx("$buildfixture hello"))).text,"hello");
    }finally{await router.handle(ctx("7console close"));}
});
test("automatic runtime activation never enables live WhatsApp or an unapproved group runtime",async()=>{
    let live=0,executed=0;
    const router=createConsoleRouter({enabled:true,autoActivate:true,directPrivateRuntime:true,directGroupRuntime:false,enableBridge:true,directPrivateDelivery:true,runDraft:async()=>{executed++;throw Error("must_not_run");}});
    const pv=text=>ctx(text,{chat:sender,isGroup:false,message:{key:{id:String(++seq),remoteJid:sender,fromMe:false}},sock:{sendMessage:async()=>{live++;}}});
    try{
        const r=await router.handle(pv('$await sock.sendMessage(m.chat,{text:"hello"})'));
        assert.match(r.text,/WhatsApp desativado|Sintaxe de envio não permitida/);
        assert.equal((await router.handle(ctx("$console.log(1)"))).handled,false);
        assert.equal((await router.handle({...pv("~print(1)"),isOwner:false})).handled,false);
        assert.equal(live,0);
        assert.equal(executed,0);
    }finally{await router.handle(pv("7console close"));}
});


test("unsupported automatic coverage saves syntax-checked draft without claiming functional success",async()=>{
    const base=ctx(),manager=await createFileManager(base);let generated=0;
    try{
        const agent=createDraftAgent(base,{manager,autoApplyDrafts:true,planCases:async()=>{throw Error("test_plan_unsupported");},
            generate:async input=>{generated++;assert.equal(input.functional.status,"unsupported");return {source:good,summary:"Draft only"};},
            runDraft:async()=>{throw Error("must_not_run");}});
        const p=await agent.propose(ctx(),{mode:"build",name,task:"External integration",autoCases:true});
        assert.equal(p.applied,true);
        assert.equal(p.validationNote,"unsupported_test_suite");
        assert.equal(p.functional,undefined);
        assert.equal((await manager.read(name)).source,good);
        assert.equal(generated,1);
    }finally{await manager.close();}
});
test("unsupported coverage is reported separately from successful functional tests",async()=>{
    const router=createConsoleRouter({enabled:true,autoApplyDrafts:true,planCases:async()=>{throw Error("test_plan_unsupported");},generateCode:async()=>({source:good,summary:"Requires integration"}),runDraft:async()=>{throw Error("must_not_run");}});
    try{
        await router.handle(ctx("7console shell on"));
        const r=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"External integration",autoCases:true})));
        assert.match(r.text,/Rascunho criado/);
        assert.match(r.text,/Testes funcionais: não executados/);
        assert.match(r.text,/Cobertura indisponível/);
        assert.doesNotMatch(r.text,/passed|confirmar alteracao/);
    }finally{await router.handle(ctx("7console close"));}
});
const menuFixture={text:"Escolha uma opção",buttons:[{id:"info",label:"Informações"},{id:"help",label:"Ajuda"}]};
const menuPlan=[{args:[],expectedMenu:menuFixture},{args:["info"],expected:"Informações"},{args:["help"],expected:"Ajuda"}];
const menuSource='module.exports={name:"buildfixture",description:"Menu",execute:async ctx=>{if(ctx.args[0]==="info")return await ctx.reply("Informações");if(ctx.args[0]==="help")return await ctx.reply("Ajuda");await ctx.replyMenu('+JSON.stringify(menuFixture)+');}};';
test("interactive planner generates structured menu and separate action expectations",async()=>{
    const {generateCases}=require("../src/utils/aiDraftAgent");
    const plan=await generateCases({task:"Crie menu com botões Informações e Ajuda",name},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
        const body=JSON.parse(opts.body);
        assert.ok(body.generationConfig.responseSchema.properties.cases.items.properties.expectedMenu);
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({supported:true,cases:menuPlan})}]}}]}));
    }});
    assert.deepEqual(plan,menuPlan);
});
test("menu test cases require valid distinct action IDs and never accept text as a menu",async()=>{
    const {validateCases,encodeTest,decodeTest}=require("../src/utils/aiCommandTest");
    assert.deepEqual(decodeTest(encodeTest(menuSource,menuPlan).source),{source:menuSource,cases:menuPlan});
    assert.throws(()=>validateCases([{args:[],expectedMenu:{text:"Menu",buttons:[{id:"x",label:"X"},{id:"x",label:"Y"}]}}]),/invalid_test_cases/);
    assert.throws(()=>validateCases([{args:[],expected:"text",expectedMenu:menuFixture}]),/invalid_test_cases/);
    assert.throws(()=>validateCases([{args:[],expectedMenu:{text:"Menu",buttons:[{id:"x|admin",label:"X"}]}}]),/invalid_test_cases/);
});
test("menu build preserves structured test plan and labels simulation coverage",async()=>{
    const router=createConsoleRouter({enabled:true,autoApplyDrafts:true,planCases:async()=>menuPlan,generateCode:async input=>{
        assert.deepEqual(input.functional.cases,menuPlan);return {source:menuSource,summary:"Menu"};
    },runDraft:async d=>{
        assert.deepEqual(decodeTest(d.source),{source:menuSource,cases:menuPlan});
        return {hash:d.hash,status:"passed",exitCode:0,output:"fixture"};
    }});
    try{
        await router.handle(ctx("7console shell on"));
        const r=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Crie menu com botões",autoCases:true})));
        assert.match(r.text,/Rascunho criado/);
        assert.match(r.text,/Testes funcionais: passed \(3 casos\)/);
        assert.match(r.text,/entrega e cliques reais ainda não validados/);
    }finally{await router.handle(ctx("7console close"));}
});
test("menu preview renders simulated buttons without claiming actual delivery",()=>{
    const {formatPreviewOutput}=require("../src/utils/aiDraftPreview");
    const text=formatPreviewOutput({status:"passed",truncated:false,output:JSON.stringify([{type:"menu",menu:menuFixture}])});
    assert.equal(text,"[Menu simulado]\nEscolha uma opção\nInformações — info\nAjuda — help");
});
test("quick reply menu payload survives Baileys codec and routes actions to its own command",async()=>{
    const lib=require("@whiskeysockets/baileys");
    const {menuContent,verifyMenuWire,parseMenuAction,sendDraftMenu}=require("../src/utils/aiDraftMenu");
    const content=menuContent("buildfixture",menuFixture);
    const decoded=verifyMenuWire(content,lib.proto.Message);
    const buttons=decoded.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons;
    assert.deepEqual(buttons.map(b=>parseMenuAction(JSON.parse(b.buttonParamsJson).id)),[{command:"buildfixture",action:"info"},{command:"buildfixture",action:"help"}]);
    assert.equal(parseMenuAction("draft_menu|buildfixture|help extra"),null);
    assert.equal(parseMenuAction("draft_menu|../test|help"),null);
    let relayed=0;
    await sendDraftMenu({chat,sock:{user:{id:sender},relayMessage:async(to,message,options)=>{assert.equal(to,chat);assert.ok(options.messageId);verifyMenuWire(message,lib.proto.Message);relayed++;}},command:"buildfixture"},menuFixture,{baileys:lib});
    assert.equal(relayed,1);
});


test("named draft previews deliver multiple messages in order and bind interactive actions to the owner session",async()=>{
    let clock=1000,runs=0;
    const router=createConsoleRouter({enabled:true,autoActivate:true,autoApplyDrafts:true,livePreviewMenus:true,enableBridge:true,directGroupRuntime:true,directGroupDelivery:true,now:()=>clock,planCases:async()=>menuPlan,generateCode:async()=>({source:menuSource,summary:"Menu"}),runDraft:async d=>{
        if(d.language==="command_test")return {hash:d.hash,status:"passed",exitCode:0,output:"fixture"};
        runs++;
        const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
        const output=await new AsyncFunction(d.source)();
        return {hash:d.hash,status:"passed",exitCode:0,output};
    }});
    const click=(token,action,changes={})=>ctx("",{previewMenuId:"draft_preview|"+token+"|"+action,...changes});
    try{
        const built=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Menu",autoCases:true})));
        assert.match(built.text,/Rascunho criado/);
        const r=await router.handle(ctx("$buildfixture"));
        assert.equal(r.messages.length,1);
        assert.equal(r.messages[0].type,"menu");
        assert.deepEqual(r.messages[0].menu,menuFixture);
        const token=r.messages[0].token;
        assert.match(token,/^[a-f0-9]{32}$/);
        assert.equal((await router.handle(click(token,"info",{isOwner:false}))).handled,false);
        assert.match((await router.handle(click(token,"info",{sessionId:"other"}))).text,/expirado/);
        assert.match((await router.handle(click(token,"not_registered"))).text,/inválida/);
        const input=click(token,"info");
        assert.equal((await router.handle(input)).text,"Informações");
        assert.equal((await router.handle(input)).text,undefined);
        assert.equal((await router.handle(click(token,"help"))).text,"Ajuda");
        const multiple='module.exports={name:"multiteste",execute:async ctx=>{await ctx.reply("Primeira");await ctx.reply("Segunda");}};';
        const result=await router.handle(ctx("$"+multiple));
        assert.deepEqual(result.messages,[{type:"text",text:"Primeira"},{type:"text",text:"Segunda"}]);
        clock+=120001;
        assert.match((await router.handle(click(token,"info"))).text,/expirado/);
        assert.equal(runs,4);
    }finally{await router.handle(ctx("7console close"));}
});
test("preview transport sends separate messages and a codec verified menu only to the authorized chat",async()=>{
    const {deliverPreviewMessages}=require("../src/utils/aiConsoleRouter");
    const {menuContent,verifyMenuWire,parsePreviewAction}=require("../src/utils/aiDraftMenu");
    const lib=require("@whiskeysockets/baileys");
    const token="a".repeat(32),calls=[];
    const c=ctx("",{sock:{sendMessage:async(to,payload)=>{assert.equal(to,chat);calls.push(payload.text);}}});
    const messages=[{type:"text",text:"Primeira"},{type:"menu",menu:menuFixture,token,command:"buildfixture"},{type:"text",text:"Segunda"}];
    const sendMenu=async(context,menu,opts)=>{
        assert.equal(context.chat,chat);
        const payload=menuContent(context.command,menu,opts);
        const decoded=verifyMenuWire(payload,lib.proto.Message);
        const id=JSON.parse(decoded.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons[0].buttonParamsJson).id;
        assert.deepEqual(parsePreviewAction(id),{token,action:"info"});
        calls.push("menu");
    };
    await deliverPreviewMessages(c,messages,{sendMenu,groupAllowed:true});
    assert.deepEqual(calls,["Primeira","menu","Segunda"]);
    await deliverPreviewMessages({...c,isOwner:false},messages,{sendMenu,groupAllowed:true});
    await deliverPreviewMessages(c,messages,{sendMenu,groupAllowed:false});
    assert.deepEqual(calls,["Primeira","menu","Segunda"]);
    await deliverPreviewMessages(c,messages,{groupAllowed:true,sendMenu:async()=>{throw Error("transport error");}});
    assert.equal(calls[3],"Primeira");
    assert.match(calls[4],/Não foi possível confirmar o envio do menu/);
    assert.equal(calls.length,5);
});


test("button-only requests plan all three click actions before generation",async()=>{
    const {generateCases}=require("../src/utils/aiDraftAgent");
    const {validateCases,encodeTest,decodeTest}=require("../src/utils/aiCommandTest");
    const menu={text:"Escolha uma opção",buttons:[{id:"info",label:"Informações"},{id:"calc",label:"Calculadora"},{id:"help",label:"Ajuda"}]};
    const plan=[{args:[],expectedMenu:menu},...menu.buttons.map(b=>({args:[b.id],expected:b.label}))];
    const invoke=cases=>generateCases({task:"exiba três botões interativos: Informações, Calculadora e Ajuda. Cada botão deve executar uma ação correspondente.",name},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
        const body=JSON.parse(opts.body);
        assert.equal(body.generationConfig.responseSchema.properties.cases.maxItems,4);
        assert.ok(body.generationConfig.responseSchema.properties.cases.items.properties.expectedMenu);
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({supported:true,cases})}]}}]}));
    }});
    assert.deepEqual(await invoke(plan),plan);
    assert.deepEqual(decodeTest(encodeTest(good,plan).source).cases,plan);
    await assert.rejects(invoke(plan.slice(0,3)),/test_plan_invalid/);
    await assert.rejects(invoke([plan[0],plan[1],plan[2],{args:["other"],expected:"Other"}]),/test_plan_invalid/);
    assert.throws(()=>validateCases([0,1,2,3].map(n=>({args:[String(n)],expected:String(n)}))),/invalid_test_cases/);
});
test("build progress is emitted before each real stage, including retry, not replayed afterward",async()=>{
    const events=[],plan=[{args:["hello"],expected:"hello"},{args:["world"],expected:"world"}];let attempts=0;
    const router=createConsoleRouter({enabled:true,autoActivate:true,autoApplyDrafts:true,directGroupRuntime:true,planCases:async()=>{events.push("plan_work");return plan;},generateCode:async()=>{events.push("generation_work");return {source:++attempts===1?bad:good,summary:"Fixture"};},runDraft:async d=>{events.push("test_work");return run(d);}});
    try{
        const message=ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Echo",autoCases:true}));
        const progress=async stage=>{events.push(stage);if(stage==="repairing")throw Error("send failed");};
        const result=await router.handle(message,{onProgress:progress});
        assert.match(result.text,/Testes funcionais: passed/);
        assert.deepEqual(events,["planning","plan_work","generating","generation_work","testing","test_work","repairing","generation_work","testing","test_work"]);
        await router.handle(message,{onProgress:progress});
        assert.equal(events.length,10);
    }finally{await router.handle(ctx("7console close"));}
});
test("progress transport rejects unauthorized origins and arbitrary messages",async()=>{
    const {sendBuildProgress}=require("../src/utils/aiConsoleRouter");
    const calls=[],c=ctx("",{sock:{sendMessage:async(to,m)=>{assert.equal(to,chat);calls.push(m.text);}}});
    assert.equal(await sendBuildProgress(c,"generating",{groupAllowed:true}),true);
    assert.deepEqual(calls,["Estou criando o código."]);
    assert.equal(await sendBuildProgress(c,"arbitrary generated message",{groupAllowed:true}),false);
    assert.equal(await sendBuildProgress({...c,isOwner:false},"testing",{groupAllowed:true}),false);
    assert.equal(await sendBuildProgress(c,"testing",{groupAllowed:false}),false);
    assert.equal(await sendBuildProgress({...c,sock:{sendMessage:()=>new Promise(()=>{})}},"testing",{groupAllowed:true,timeoutMs:5}),false);
    assert.equal(calls.length,1);
});


test("rapid authorized clicks queue FIFO with bounded capacity and duplicate suppression",async()=>{
    let releaseFirst,startFirst;
    const entered=new Promise(resolve=>{startFirst=resolve;});
    const gate=new Promise(resolve=>{releaseFirst=resolve;});
    let calls=0,concurrent=0,maxConcurrent=0;
    const order=[];
    const router=createConsoleRouter({enabled:true,autoActivate:true,autoApplyDrafts:true,livePreviewMenus:true,enableBridge:true,directGroupRuntime:true,directGroupDelivery:true,planCases:async()=>menuPlan,generateCode:async()=>({source:menuSource,summary:"Menu"}),runDraft:async d=>{
        if(d.language==="command_test")return {hash:d.hash,status:"passed",exitCode:0,output:"fixture"};
        calls++;
        concurrent++;maxConcurrent=Math.max(maxConcurrent,concurrent);
        try{
            if(calls===2){startFirst();await gate;}
            const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
            const output=await new AsyncFunction(d.source)();
            order.push(JSON.parse(output)[0]);
            return {hash:d.hash,status:"passed",exitCode:0,output};
        }finally{concurrent--;}
    }});
    try{
        const built=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Menu",autoCases:true})));
        assert.match(built.text,/Rascunho criado/);
        const menu=await router.handle(ctx("$buildfixture"));
        const token=menu.messages[0].token;
        const click=action=>ctx("",{previewMenuId:"draft_preview|"+token+"|"+action});
        const first=click("info"),second=click("help"),third=click("info"),fourth=click("help");
        const a=router.handle(first);
        await entered;
        const b=router.handle(second),c=router.handle(third),d=router.handle(fourth);
        assert.equal((await router.handle(first)).text,undefined);
        assert.equal((await router.handle(second)).text,undefined);
        assert.match((await router.handle(click("invalid"))).text,/inválida/);
        assert.match((await router.handle(click("info"))).text,/Fila de testes cheia/);
        assert.match((await router.handle(ctx("$buildfixture"))).text,/Console ocupada/);
        assert.equal(calls,2);
        releaseFirst();
        const results=await Promise.all([a,b,c,d]);
        assert.deepEqual(results.map(r=>r.text),["Informações","Ajuda","Informações","Ajuda"]);
        assert.deepEqual(order.slice(1),["Informações","Ajuda","Informações","Ajuda"]);
        assert.equal(maxConcurrent,1);
        assert.equal(calls,5);
    }finally{releaseFirst();await router.handle(ctx("7console close"));}
});
test("queued click rechecks menu expiry at execution, not just enqueue",async()=>{
    let clock=1000,releaseFirst,startFirst,calls=0;
    const entered=new Promise(resolve=>{startFirst=resolve;});
    const gate=new Promise(resolve=>{releaseFirst=resolve;});
    const router=createConsoleRouter({enabled:true,autoActivate:true,autoApplyDrafts:true,livePreviewMenus:true,enableBridge:true,directGroupRuntime:true,directGroupDelivery:true,now:()=>clock,planCases:async()=>menuPlan,generateCode:async()=>({source:menuSource,summary:"Menu"}),runDraft:async d=>{
        if(d.language==="command_test")return {hash:d.hash,status:"passed",exitCode:0,output:"fixture"};
        if(++calls===2){startFirst();await gate;}
        const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
        return {hash:d.hash,status:"passed",exitCode:0,output:await new AsyncFunction(d.source)()};
    }});
    try{
        await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Menu",autoCases:true})));
        const menu=await router.handle(ctx("$buildfixture"));
        const token=menu.messages[0].token;
        const click=action=>ctx("",{previewMenuId:"draft_preview|"+token+"|"+action});
        const a=router.handle(click("info"));
        await entered;
        const b=router.handle(click("help"));
        clock+=120001;
        releaseFirst();
        assert.equal((await a).text,"Informações");
        assert.match((await b).text,/expirado/);
        assert.equal(calls,2);
    }finally{releaseFirst();await router.handle(ctx("7console close"));}
});


const listMediaFixture={imageMessage:{url:"https://example.invalid/test-image",directPath:"/test-image",mimetype:"image/jpeg",width:1,height:1}};
const listFixture={text:"Selecione uma opção",buttonText:"Abrir lista",rows:[
    {id:"info",label:"Informações",description:"Sobre o comando"},
    {id:"help",label:"Ajuda",description:"Como usar"},
    {id:"status",label:"Status",description:"Estado de teste"},
    {id:"about",label:"Sobre",description:"Detalhes"},
    {id:"exit",label:"Sair",description:"Encerrar a seleção"}
]};
const listPlan=[{args:[],expectedMenu:listFixture},...listFixture.rows.map(r=>({args:[r.id],expected:r.label}))];
const listSource='module.exports={name:"buildfixture",description:"Lista",execute:async ctx=>{const menu='+JSON.stringify(listFixture)+';const row=menu.rows.find(r=>r.id===ctx.args[0]);if(row)return await ctx.reply(row.label);await ctx.replyMenu(menu);}};';
test("list planner covers every row with an independent action case",async()=>{
    const {generateCases}=require("../src/utils/aiDraftAgent");
    const {validateMenu,validateCases,encodeTest,decodeTest}=require("../src/utils/aiCommandTest");
    const invoke=cases=>generateCases({task:"Crie uma lista interativa com cinco opções",name},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
        const body=JSON.parse(opts.body);
        assert.equal(body.generationConfig.responseSchema.properties.cases.maxItems,6);
        assert.ok(body.generationConfig.responseSchema.properties.cases.items.properties.expectedMenu.properties.rows);
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({supported:true,cases})}]}}]}));
    }});
    assert.deepEqual(await invoke(listPlan),listPlan);
    assert.deepEqual(decodeTest(encodeTest(listSource,listPlan).source),{source:listSource,cases:listPlan});
    await assert.rejects(invoke(listPlan.slice(0,-1)),/test_plan_invalid/);
    assert.throws(()=>validateMenu({...listFixture,buttons:[]}),/invalid_menu/);
    assert.throws(()=>validateMenu({...listFixture,rows:[listFixture.rows[0],listFixture.rows[0]]}),/invalid_menu/);
    assert.throws(()=>validateMenu({...listFixture,rows:[...listFixture.rows,{id:"another",label:"Another",description:""}]}),/invalid_menu/);
    assert.throws(()=>validateCases([{args:[],expectedMenu:{...listFixture,rows:[{id:"../admin",label:"A",description:""},{id:"b",label:"B",description:""}]}}]),/invalid_test_cases/);
});
test("selectable list survives the installed Baileys codec and uses opaque row IDs",async()=>{
    const lib=require("@whiskeysockets/baileys");
    const {menuContent,verifyMenuWire,parsePreviewAction,sendDraftMenu}=require("../src/utils/aiDraftMenu");
    const previewToken="b".repeat(32);
    assert.throws(()=>menuContent("buildfixture",listFixture,{previewToken}),/menu_image_missing/);
    const c=menuContent("buildfixture",listFixture,{previewToken,media:listMediaFixture});
    const wire=verifyMenuWire(c,lib.proto.Message);
    assert.equal(wire.viewOnceMessage,null);
    const card=wire.interactiveMessage.carouselMessage.cards[0];
    assert.equal(card.header.hasMediaAttachment,true);
    assert.equal(card.header.imageMessage.directPath,listMediaFixture.imageMessage.directPath);
    const button=card.nativeFlowMessage.buttons[0];
    assert.equal(button.name,"single_select");
    const params=JSON.parse(button.buttonParamsJson);
    assert.equal(params.title,listFixture.buttonText);
    assert.deepEqual(params.sections[0].rows.map(row=>parsePreviewAction(row.id)),listFixture.rows.map(row=>({token:previewToken,action:row.id})));
    assert.deepEqual(params.sections[0].rows.map(row=>row.description),listFixture.rows.map(row=>row.description));
    let relayed=0;
    await sendDraftMenu({chat,command:"buildfixture",sock:{user:{id:sender},relayMessage:async(to,message,options)=>{assert.equal(to,chat);verifyMenuWire(message,lib.proto.Message);const biz=options.additionalNodes.find(n=>n.tag==="biz");assert.equal(biz.attrs.actual_actors,"2");assert.equal(biz.content.some(n=>n.tag==="quality_control"),true);relayed++;}}},listFixture,{baileys:lib,previewToken,prepareListMedia:async()=>listMediaFixture});
    assert.equal(relayed,1);
});
test("saved list preview routes every selectable row back to isolated draft",async()=>{
    const router=createConsoleRouter({enabled:true,autoActivate:true,autoApplyDrafts:true,livePreviewMenus:true,enableBridge:true,directGroupRuntime:true,directGroupDelivery:true,planCases:async()=>listPlan,generateCode:async()=>({source:listSource,summary:"Lista"}),runDraft:async d=>{
        if(d.language==="command_test"){
            assert.deepEqual(decodeTest(d.source).cases,listPlan);
            return {hash:d.hash,status:"passed",exitCode:0,output:"fixture"};
        }
        const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
        return {hash:d.hash,status:"passed",exitCode:0,output:await new AsyncFunction(d.source)()};
    }});
    try{
        const p=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Lista interativa",autoCases:true})));
        assert.match(p.text,/passed \(6 casos\)/);
        const m=(await router.handle(ctx("$buildfixture"))).messages[0];
        assert.deepEqual(m.menu,listFixture);
        const compatible=(await router.handle(ctx("$buildfixture --compat"))).messages[0];
        assert.equal(compatible.compatibility,true);
        assert.deepEqual(compatible.menu,listFixture);
        assert.notEqual(compatible.token,m.token);
        const action=id=>ctx("",{previewMenuId:"draft_preview|"+m.token+"|"+id});
        for(const row of listFixture.rows)assert.equal((await router.handle(action(row.id))).text,row.label);
        assert.match((await router.handle(action("unregistered"))).text,/inválida/);
        const {formatPreviewOutput}=require("../src/utils/aiDraftPreview");
        assert.match(formatPreviewOutput({status:"passed",truncated:false,output:JSON.stringify([{type:"menu",menu:listFixture}])}),/^\[Lista simulada\]/);
    }finally{await router.handle(ctx("7console close"));}
});


test("native list delivery is visible even if relay acknowledges without rendering",async()=>{
    const {deliverPreviewMessages}=require("../src/utils/aiConsoleRouter");
    const {menuContent,verifyMenuWire}=require("../src/utils/aiDraftMenu");
    const lib=require("@whiskeysockets/baileys"),token="a".repeat(32),events=[];
    const c=ctx("",{sock:{sendMessage:async(to,m)=>{assert.equal(to,chat);events.push({text:m.text});}}});
    const message={type:"menu",menu:listFixture,command:"buildfixture",token};
    const sendMenu=async(c,menu,options)=>{
        assert.equal(c.chat,chat);assert.equal(options.previewToken,token);
        const wire=verifyMenuWire(menuContent(c.command,menu,{...options,media:listMediaFixture}),lib.proto.Message);
        const card=menu.rows?wire.interactiveMessage.carouselMessage.cards[0]:wire.viewOnceMessage.message.interactiveMessage;
        events.push({buttons:card.nativeFlowMessage.buttons});
    };
    await deliverPreviewMessages(c,[message],{groupAllowed:true,sendMenu});
    assert.equal(events.length,2);
    assert.match(events[0].text,/\$buildfixture info/);
    assert.match(events[0].text,/\$buildfixture --compat/);
    assert.equal(events[1].buttons[0].name,"single_select");
    events.length=0;
    await deliverPreviewMessages(c,[{...message,compatibility:true}],{groupAllowed:true,sendMenu});
    assert.equal(events.length,3);
    assert.equal(events[1].buttons.length,3);
    assert.equal(events[2].buttons.length,2);
    assert.deepEqual(events.slice(1).flatMap(e=>e.buttons.map(b=>[b.name,JSON.parse(b.buttonParamsJson).id])),listFixture.rows.map(r=>["quick_reply","draft_preview|"+token+"|"+r.id]));
    events.length=0;
    await deliverPreviewMessages(c,[message],{groupAllowed:true,sendMenu:async()=>{throw Error("relay failed");}});
    assert.equal(events.length,2);
    assert.match(events[1].text,/opções em texto acima/);
    events.length=0;
    await deliverPreviewMessages({...c,isOwner:false},[message],{groupAllowed:true,sendMenu});
    assert.equal(events.length,0);
});


test("list uses the same single-card carousel builder as the existing menu, with private and group relay nodes",()=>{
    const lib=require("@whiskeysockets/baileys");
    const reference=require("../src/utils/sendMenuReferencia.funcionando");
    const {menuContent,verifyMenuWire}=require("../src/utils/aiDraftMenu");
    const c=menuContent("buildfixture",listFixture,{previewToken:"c".repeat(32),media:listMediaFixture});
    const card=c.interactiveMessage.carouselMessage.cards[0],button=card.nativeFlowMessage.buttons[0];
    const expected=reference.carouselContent({button,media:listMediaFixture,body:listFixture.text,footer:listFixture.text});
    assert.deepEqual(c,expected);
    assert.equal(c.viewOnceMessage,undefined);
    assert.equal(c.interactiveMessage.nativeFlowMessage,null);
    assert.equal(reference.menuRelayNodes(sender)[0].tag,"bot");
    assert.equal(reference.menuRelayNodes(chat)[0].tag,"biz");
    assert.throws(()=>verifyMenuWire({...c,interactiveMessage:{...c.interactiveMessage,carouselMessage:{cards:[{...card,header:{hasMediaAttachment:true}}]}}},lib.proto.Message),/menu_codec_unavailable/);
});


const mediaFixture={kind:"document",fileName:"relatorio.txt",text:"Resultado: 42\nConcluído."};
test("media descriptors and independent single-case document planning reject arbitrary data sources",async()=>{
    const {validateMedia,encodeTest,decodeTest}=require("../src/utils/aiCommandTest");
    const {generateCases}=require("../src/utils/aiDraftAgent");
    const cases=[{args:[],expectedMedia:mediaFixture}];
    const task="Envie um documento de texto chamado relatorio.txt";
    assert.deepEqual(await generateCases({task,name},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
        assert.ok(JSON.parse(opts.body).generationConfig.responseSchema.properties.cases.items.properties.expectedMedia);
        return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({supported:true,cases})}]}}]}));
    }}),cases);
    assert.deepEqual(decodeTest(encodeTest(good,cases).source).cases,cases);
    for(const bad of [
        {...mediaFixture,fileName:"../secrets.txt"},
        {...mediaFixture,fileName:"test.exe"},
        {...mediaFixture,text:"a".repeat(601)},
        {...mediaFixture,text:"hidden\u0000"},
        {...mediaFixture,url:"https://example.invalid"},
        {kind:"image",fixture:"/etc/passwd",caption:"test"},
        {kind:"audio",fixture:"https://example.invalid/audio"},
        {kind:"video",fixture:"menu-audio"}
    ])assert.throws(()=>validateMedia(bad),/invalid_media/);
});
test("named draft previews send controlled media descriptors, pasted previews remain simulated",async()=>{
    const source='module.exports={name:"buildfixture",description:"Document",execute:async ctx=>{await ctx.replyMedia('+JSON.stringify(mediaFixture)+');}};';
    const router=createConsoleRouter({enabled:true,autoActivate:true,autoApplyDrafts:true,enableBridge:true,directGroupRuntime:true,directGroupDelivery:true,planCases:async()=>[{args:[],expectedMedia:mediaFixture}],generateCode:async()=>({source,summary:"Document"}),runDraft:async d=>{
        if(d.language==="command_test"){
            assert.deepEqual(decodeTest(d.source).cases,[{args:[],expectedMedia:mediaFixture}]);
            return {hash:d.hash,status:"passed",exitCode:0,output:"fixture"};
        }
        const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
        return {hash:d.hash,status:"passed",exitCode:0,output:await new AsyncFunction(d.source)()};
    }});
    try{
        const build=await router.handle(ctx("\\ ai build "+name+"\n"+JSON.stringify({task:"Documento",autoCases:true})));
        assert.match(build.text,/passed \(1 casos\)/);
        assert.match(build.text,/Descritores de mídia testados por simulação/);
        const preview=await router.handle(ctx("$buildfixture"));
        assert.deepEqual(preview.messages,[{type:"media",media:mediaFixture}]);
        assert.match((await router.handle(ctx("$"+source))).text,/Mídia simulada/);
        const {decodePreviewMessages}=require("../src/utils/aiDraftPreview");
        const invalid=decodePreviewMessages({status:"passed",truncated:false,output:JSON.stringify(["valid",{type:"media",media:{...mediaFixture,fileName:"../secret.txt"}}])});
        assert.equal(invalid.length,1);
        assert.match(invalid[0].text,/Não foi possível/);
    }finally{await router.handle(ctx("7console close"));}
});
test("media transport only uses approved fixtures or generated UTF-8 buffers and authorized preview chat",async()=>{
    const {sendDraftMedia,readFixture}=require("../src/utils/aiDraftMedia");
    const {deliverPreviewMessages}=require("../src/utils/aiConsoleRouter");
    const calls=[],c=ctx("",{sock:{sendMessage:async(to,payload)=>{assert.equal(to,chat);calls.push(payload);}}});
    const image={kind:"image",fixture:"menu-image",caption:"Imagem de teste"},audio={kind:"audio",fixture:"menu-audio"};
    const fixtureIds=[];
    const loadFixture=async id=>{fixtureIds.push(id);return Buffer.from(id);};
    await sendDraftMedia(c,image,{loadFixture});
    await sendDraftMedia(c,audio,{loadFixture});
    assert.deepEqual(fixtureIds,["menu-image","menu-audio"]);
    assert.equal(calls[0].caption,image.caption);
    assert.equal(calls[1].mimetype,"audio/mpeg");
    assert.equal(calls[1].ptt,false);
    const message={type:"media",media:mediaFixture};
    await deliverPreviewMessages(c,[message],{groupAllowed:true});
    assert.equal(calls[2].document.toString("utf8"),mediaFixture.text);
    assert.equal(calls[2].fileName,mediaFixture.fileName);
    assert.equal(calls[2].mimetype,"text/plain");
    await deliverPreviewMessages({...c,isOwner:false},[message],{groupAllowed:true});
    await deliverPreviewMessages(c,[message],{groupAllowed:false});
    assert.equal(calls.length,3);
    await assert.rejects(sendDraftMedia(c,{...image,fixture:"../../secret"},{loadFixture}),/invalid_media/);
    assert.equal(fixtureIds.length,2);
    await deliverPreviewMessages(c,[message],{groupAllowed:true,sendMedia:async()=>{throw Error("delivery failed");}});
    assert.match(calls[3].text,/Não foi possível confirmar/);
    const jpeg=await readFixture("menu-image"),mp3=await readFixture("menu-audio");
    assert.equal(jpeg.subarray(0,3).toString("hex"),"ffd8ff");
    assert.equal(mp3.subarray(0,3).toString(),"ID3");
    assert.equal(require("../src/utils/aiDraftMedia").isMp3(mp3),true);
    await assert.rejects(readFixture("../private"),/invalid_media/);
});


test("expanded media transport preserves actual binary format for video, generated sticker and audio document",async()=>{
    const {sendDraftMedia,readFixture,makeSticker,isMp3}=require("../src/utils/aiDraftMedia");
    const {validateMedia,encodeTest,decodeTest}=require("../src/utils/aiCommandTest");
    const lib=require("@whiskeysockets/baileys"),sharp=require("sharp");
    const mp3=await readFixture("menu-audio");
    assert.equal(isMp3(mp3),true);
    assert.equal(isMp3(Buffer.from("ID3")),false);
    assert.equal(isMp3(Buffer.from("OggSxxxx")),false);
    const video={kind:"video",fixture:"menu-video",caption:"Vídeo de teste"};
    const sticker={kind:"sticker",fixture:"menu-image"};
    const audioDoc={kind:"audio-document",fixture:"menu-audio",fileName:"amostra.mp3"};
    const cases=[video,sticker,audioDoc].map((m,i)=>({args:[String(i)],expectedMedia:m}));
    assert.deepEqual(decodeTest(encodeTest(good,cases).source).cases,cases);
    const sent=[],c=ctx("",{sock:{sendMessage:async(to,content)=>{assert.equal(to,chat);sent.push(content);}}});
    for(const media of [video,sticker,audioDoc])await sendDraftMedia(c,media);
    assert.equal(sent[0].video.subarray(4,8).toString(),"ftyp");
    assert.equal(sent[0].mimetype,"video/mp4");
    const metadata=await sharp(sent[1].sticker).metadata();
    assert.deepEqual([metadata.format,metadata.width,metadata.height],["webp",512,512]);
    assert.deepEqual(sent[2].document,mp3);
    assert.equal(sent[2].mimetype,"audio/mpeg");
    assert.equal(sent[2].fileName,"amostra.mp3");
    assert.throws(()=>validateMedia({...audioDoc,fileName:"amostra.ogg"}),/invalid_media/);
    assert.throws(()=>validateMedia({...video,fixture:"menu-audio"}),/invalid_media/);
    assert.throws(()=>validateMedia({...sticker,animated:true}),/invalid_media/);
});
test("media planner handles accented audio and newer formats",async()=>{
    const {generateCases}=require("../src/utils/aiDraftAgent");
    const entries=[["áudio de teste",{kind:"audio",fixture:"menu-audio"}],["vídeo de teste",{kind:"video",fixture:"menu-video",caption:"Teste"}],["figurinha de teste",{kind:"sticker",fixture:"menu-image"}]];
    for(const [task,expectedMedia] of entries){
        const cases=[{args:[],expectedMedia}];
        const result=await generateCases({task,name},{env:{GEMINI_API_KEY:"fixture"},fetchImpl:async(url,opts)=>{
            const schema=JSON.parse(opts.body).generationConfig.responseSchema;
            assert.ok(schema.properties.cases.items.properties.expectedMedia.properties.kind.enum.includes(expectedMedia.kind));
            return new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({supported:true,cases})}]}}]}));
        }});
        assert.deepEqual(result,cases);
    }
});
