"use strict";
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {createHash,randomBytes}=require("node:crypto");
const {createConsole,parseConsole,compactJavaScript,compactPython}=require("./aiDeveloperConsole");
const {createFileManager}=require("./aiFileManager");
const {createShellConsole}=require("./aiShellConsole");
const {normalizeResult,normalizeFailure,compactDraftOutput}=require("./aiConsoleResult");
const {configuredWorkerAsync}=require("./aiWorkerClient");
const {createBridge}=require("./aiWhatsAppBridge");
const {createDraftAgent,generateDraft,inspectProvider}=require("./aiDraftAgent");
const {projectContext}=require("./aiProjectContext");
const {analyzeDraft,formatArchitecture}=require("./aiArchitectureReview");
const {diagnoseDraft,formatDiagnosis}=require("./aiBugDetection");
const {testCommand,validateCases,menuActions}=require("./aiCommandTest");
const {previewDraft,validateArgs,isPastedCommand,parsePastedCommand,decodePreviewMessages,formatPreviewMessage}=require("./aiDraftPreview");
const {parsePreviewAction,sendDraftMenu}=require("./aiDraftMenu");
const {sendDraftMedia}=require("./aiDraftMedia");
const {checkSource}=require("./aiExecutionEngine");
const {createPublicationPlanner,lookupBase,formatPlan}=require("./aiPublicationPlanner");
const {createBranch}=require("./aiBranchManager");
const {writeCommit}=require("./aiCommitWriter");
const {openPullRequest}=require("./aiPullRequestWriter");
const {monitorCI,formatCI}=require("./aiCIMonitor");
const {recoverPublication,formatRecovery}=require("./aiPublicationRecovery");
const {createDiagnosticPlanner,formatPlan:formatDiagnosticPlan,formatResult:formatDiagnosticResult}=require("./aiDiagnosticPlanner");
const {selectWithGemini}=require("./aiToolSelection");
const {readCapabilities,formatCapabilities}=require("./aiMessageCapabilities");
const {validateAdvancedPoll,verifyAdvancedPoll,sendContent}=require("./aiAdvancedPolls");
const {router:pollRouter}=require("./gitplogPollRouting");
const verifyRuntimePoll=pollRouter.verify;
const prepareRuntimePoll=pollRouter.prepare;
const {parseSendSyntax}=require("./aiConsoleSendSyntax");
const {parseInspection,inspectExpression}=require("./aiConsoleInspection");
const {rawCode,autoReturn,groupRuntimeEnabled}=require("./aiCodyConsoleSyntax");
const TTL=600000,MAX_SESSIONS=8,MAX_SEEN=256;
const PATH="src/commands/(?:member|menu)/[a-z][a-z0-9_-]{0,39}\\.js";
const draftPattern=new RegExp("^\\\\[ \\t]+(new|edit)[ \\t]+("+PATH+")(?:"+ "[ \\t]+([a-f0-9]{64}))?\\r?\\n([\\s\\S]+)$");
function requestKind(ctx){
    if(typeof ctx?.text!=="string"||typeof ctx.prefix!=="string"||!ctx.prefix)return null;
    const t=ctx.text;
    if(ctx.previewMenuId!==undefined){const action=parsePreviewAction(ctx.previewMenuId);return action?{kind:"preview_click",...action}:null;}
    const control=ctx.prefix+"console";
    if(t===control||t.startsWith(control+" "))return {kind:"control",args:t.slice(control.length).trim().split(/\s+/).filter(Boolean)};
    const diagnosis=/^confirmar diagnostico ([a-f0-9]{32})$/.exec(t);
    if(diagnosis)return {kind:"diagnostic_confirm",id:diagnosis[1]};
    const pr=/^confirmar pr ([a-f0-9]{32})$/.exec(t);
    if(pr)return {kind:"pr_confirm",id:pr[1]};
    const commit=/^confirmar commit ([a-f0-9]{32})$/.exec(t);
    if(commit)return {kind:"commit_confirm",id:commit[1]};
    const branch=/^confirmar branch ([a-f0-9]{32})$/.exec(t);
    if(branch)return {kind:"branch_confirm",id:branch[1]};
    const change=/^(confirmar|cancelar) alteracao ([a-f0-9]{32})$/.exec(t);
    if(change)return {kind:"change_"+change[1],id:change[2]};
    const delivery=/^(confirmar|cancelar) envio ([a-f0-9]{32})$/.exec(t);
    if(delivery)return {kind:"delivery_"+delivery[1],id:delivery[2]};
    const conf=/^(confirmar|cancelar) ([a-f0-9]{32})$/.exec(t);
    if(conf)return {kind:conf[1],id:conf[2]};
    const inspection=parseInspection(t);
    if(inspection)return {kind:"inspect_message",field:inspection};
    if(isPastedCommand(t))return {kind:"pasted_command"};
    if(compactJavaScript(t))return {kind:"runtime",compact:true};
    if(compactPython(t))return {kind:"runtime",compact:true,python:true};
    const alias=/^\$([a-z][a-z0-9_-]{0,39})(?:[ \t]+([^\r\n]+))?$/.exec(t);
    if(alias)return {kind:"draft_alias",name:alias[1],args:alias[2]?alias[2].trim().split(/\s+/u):[]};
    if(/^[$~\\](?:[ \t]|\r?\n)/.test(t))return {kind:"runtime"};
    return null;
}
function liveRequestKind(ctx){
    const req=requestKind(ctx);
    if(req&&["preview_click","inspect_message","pasted_command","draft_alias"].includes(req.kind))return req;
    if(req?.kind==="runtime"&&/^[\x24~]/.test(ctx.text))return req;
    if(typeof ctx?.text==="string"&&/^\$(?:[0-9]+\s*[-+*/%]|[({!]|[a-zA-Z_$][\w$]*[.(\[])/u.test(ctx.text))return {kind:"runtime"};
    return null;
}
function createConsoleRouter({codyMode=false,enabled=false,now=Date.now,runDraft,directPrivateRuntime=false,directPrivateDelivery=false,directGroupRuntime=false,directGroupDelivery=false,sendCard,enableBridge=false,consumeInactive=false,sendTimeoutMs=15000,generateCode,autoApplyDrafts=false,autoActivate=false,livePreviewMenus=false,planCases,probeProvider=inspectProvider,lookupPublicationBase,writePublicationBranch,writePublicationCommit,writePublicationPR,queryPublicationCI,queryPublicationRecovery,diagnosticRegistry,selectDiagnosticTools,verifyPoll=verifyAdvancedPoll,preparePollDelivery}={}){
    const sessions=new Map(),seen=new Map();
    const executions=[]; // Global rolling cost guard; closing a session does not reset it.
    const bridge=createBridge({enabled:enableBridge,now,sendTimeoutMs,verifyPoll,preparePollDelivery,directPrivateDelivery,directGroupDelivery,sendCard});
    // Serialize sandbox work without discarding valid rapid clicks. Bound retained contexts
    // globally and per owner scope; do not enqueue arbitrary code or privileged mutations.
    let busy=false,activeEvent=null;
    const clickQueue=[],queuedEvents=new Set();
    const MAX_CLICK_QUEUE=8,MAX_SCOPE_QUEUE=3;
    function release(){
        const next=clickQueue.shift();
        if(!next){busy=false;activeEvent=null;return;}
        queuedEvents.delete(next.event);
        activeEvent=next.event;
        // Transfer ownership before waking the waiter; no new request can cut in line.
        next.resume();
    }
    const reply=(text)=>({handled:true,text});
    const scope=c=>JSON.stringify([c.sessionId,c.chat,c.sender]);
    const privateDirect=ctx=>ctx.isGroup===false&&ctx.sender===ctx.chat;
    const groupDirect=ctx=>ctx.isGroup===true&&ctx.message.key.participant===ctx.sender;
    const directDelivery=ctx=>directPrivateDelivery===true&&privateDirect(ctx)||directGroupDelivery===true&&groupDirect(ctx);
    const directRuntime=ctx=>directPrivateRuntime===true&&privateDirect(ctx)||directGroupRuntime===true&&groupDirect(ctx);
    function newSession(){return {js:false,py:false,shell:false,wa:false,delivery:null,deliveryContext:null,console:createConsole({now,enablePython:true}),pending:null,manager:null,previewMenus:new Map(),expiresAt:now()+TTL};}
    async function openShell(s,ctx){
        if(s.manager)return;
        const manager=await createFileManager(ctx);
        try{
            s.terminal=createShellConsole(ctx,{manager});
            if(typeof generateCode==="function")s.agent=createDraftAgent(ctx,{manager,generate:generateCode,now,runDraft,autoApplyDrafts,planCases});
            if(!ctx.isGroup&&typeof lookupPublicationBase==="function")s.publication=createPublicationPlanner(ctx,{manager,lookup:lookupPublicationBase,now,createBranch:writePublicationBranch,writeCommit:writePublicationCommit,openPullRequest:writePublicationPR,runDraft});
            if(!ctx.isGroup&&diagnosticRegistry)s.diagnostic=createDiagnosticPlanner(ctx,{registry:diagnosticRegistry,now,selectTools:selectDiagnosticTools});
            s.manager=manager;
        }catch(e){await manager.close();throw e;}
    }
    async function close(key,s){
        if(s.delivery){bridge.cancel(s.deliveryContext,s.delivery.id);s.delivery=null;s.deliveryContext=null;}
        if(s.manager)await s.manager.close();
        sessions.delete(key);
    }
    async function sweep(){
        const t=now();
        for(const [k,s] of sessions)if(s.expiresAt<=t)await close(k,s);
        for(const [k,exp] of seen)if(exp<=t)seen.delete(k);
    }
    async function executeDraft(draft){
        const started=now();
        let r;
        try{r=normalizeResult(await runDraft(draft));}catch(e){r=normalizeFailure(e);}
        if(codyMode){
            const output=(compactDraftOutput(r,draft.language)||"(sem saída)").replace(/\x60/g,"\\u0060");
            const label=r.status==="passed"?"Resultado":r.label;
            return reply("*"+label+"* _("+(Math.max(0,now()-started))+"ms)_\n\x60\x60\x60\n"+output+(r.truncated?"\n[Saída truncada]":"")+"\n\x60\x60\x60");
        }
        if(autoActivate){
            if(r.status!=="passed")return reply(r.label+(r.truncated?" (saída truncada)":""));
            return reply((compactDraftOutput(r,draft.language)||"(sem saída)")+(r.truncated?"\n[Saída truncada]":""));
        }
        return reply([r.label,"Saída não verificada:",compactDraftOutput(r,draft.language)||"(sem saída)",...(r.truncated?["[Saída truncada]"]:[])].join("\n"));
    }
    function deliveryResult(r){
        return reply(r.status==="submitted"?"Envio submetido ao WhatsApp.":r.status==="duplicate"?"Envio duplicado ignorado.":r.status==="unsupported"?"A biblioteca não preservou as configurações solicitadas. Nenhuma enquete enviada.":r.status==="not_sent"?"Validação ou prazo de envio falhou. Nenhuma mensagem enviada.":"Não foi possível confirmar o envio. Não será repetido automaticamente.");
    }
    function draftResult(s,p){
        if(s.latestDraft!==p.name)s.lastPreview=null;
        s.latestDraft=p.name;
        const lines=["Rascunho "+(["new","build"].includes(p.mode)?"criado":"atualizado")+": "+p.name,"Sintaxe: aprovada"];
        if(p.functional)lines.push("Testes funcionais: "+p.functional.afterStatus+" ("+p.functional.caseCount+" casos)",...(p.functional.casesSource==="ai"?["Casos planejados pela IA a partir do pedido; cobertura parcial."]:p.functional.casesSource==="owner"?["Casos informados pelo dono."]:[]),...(p.functional.attempts?["Tentativas: "+p.functional.attempts]:[]),"Testes em contexto simulado.");
        else lines.push("Testes funcionais: não executados.");
        if(p.functional?.sequenceCases)lines.push("Sequência de respostas testada em ordem; entrega real ainda não validada.");
        if(p.functional?.mediaCases)lines.push("Descritores de mídia testados por simulação; entrega real ainda não validada.");
        if(p.functional?.menuCases)lines.push("Menu e ações testados por simulação; entrega e cliques reais ainda não validados.");
        if(p.validationNote==="unsupported_test_suite")lines.push("Cobertura indisponível para esta funcionalidade; rascunho não validado funcionalmente.","Resumo da IA (não verificado): "+p.summary);
        lines.push("Análise estática: "+(p.architecture.status==="no_obvious_findings"&&p.diagnosis.status==="no_obvious_findings"?"sem alertas reconhecidos":"há alertas; consulte o diagnóstico."),"Salvo no ambiente isolado. Nenhuma alteração na produção.");
        return reply(lines.join("\n"));
    }
    function previewResult(r,s,ctx,entry,name,{compatibility=false}={}){
        const messages=decodePreviewMessages(r).map(m=>{
            if(m.type==="text")return m;
            if(m.type==="media")return directRuntime(ctx)&&directDelivery(ctx)&&enableBridge&&name&&entry&&s.manager?m:{type:"text",text:formatPreviewMessage(m)};
            if(!(livePreviewMenus&&directRuntime(ctx)&&directDelivery(ctx)&&enableBridge&&name&&entry&&s.manager))return {type:"text",text:formatPreviewMessage(m)};
            const token=randomBytes(16).toString("hex");
            for(const [id,v] of s.previewMenus)if(v.expiresAt<=now())s.previewMenus.delete(id);
            while(s.previewMenus.size>=8)s.previewMenus.delete(s.previewMenus.keys().next().value);
            s.previewMenus.set(token,{name,hash:entry.currentHash,actions:new Set(menuActions(m.menu).map(b=>b.id)),expiresAt:now()+120000});
            return {type:"menu",menu:m.menu,token,command:name.split("/").pop().slice(0,-3),...(compatibility&&m.menu.rows?{compatibility:true}:{})};
        });
        return messages.length===1&&messages[0].type==="text"?reply(messages[0].text):{handled:true,messages};
    }
    async function runPreview(s,name,args,ctx,expectedHash,{compatibility=false}={}){
        if(!s.shell||!s.manager)return reply("Ative o terminal.");
        if(typeof runDraft!=="function")return reply("Worker isolado indisponível.");
        try{args=validateArgs(args);}catch{return reply("Informe até oito argumentos curtos.");}
        const entry=await s.manager.read(name);
        if(entry.originalHash!==null)return reply("Somente rascunhos novos são elegíveis.");
        if(expectedHash&&entry.currentHash!==expectedHash)return reply("O rascunho mudou. Abra o menu novamente.");
        const review=await diagnoseDraft(name,entry.source);
        if(review.syntax!=="passed"||review.status!=="no_obvious_findings"||review.architecture.status!=="no_obvious_findings")return reply("O rascunho precisa de revisão antes da prévia isolada.");
        const t=now();
        while(executions.length&&executions[0]<=t-TTL)executions.shift();
        if(executions.length>=10)return reply("Limite de 10 execuções isoladas por 10 minutos atingido.");
        executions.push(t);
        let r;
        try{r=await previewDraft(entry,args,runDraft);}catch(e){r=normalizeFailure(e);}
        if(r.status==="passed"||r.status==="failed")s.lastPreview={name,args:[...args]};
        // Process output is untrusted; a successful execution is not an assertion of correctness.
        return previewResult(r,s,ctx,entry,name,{compatibility});
    }
    function status(s){
        return "Developer Console\nJavaScript: "+(s?.js?"on":"off")+"\nPython: "+(s?.py?"on":"off")+"\nTerminal: "+(s?.shell?"on":"off")+"\nWhatsApp: "+(s?.wa?"on":"off")+"\nDeveloper Agent: "+(s?.agent?"ativo":typeof generateCode==="function"?"disponível (ative o terminal)":"indisponível")+"\nWorker: "+(typeof runDraft==="function"?"configurado":"indisponível")+"\nRascunhos isolados; resultados visíveis nesta conversa.";
    }
    return Object.freeze({
        async sweepExpired(){
            if(busy)return false;
            busy=true;
            try{await sweep();return true;}finally{release();}
        },
        async handle(ctx,{onProgress}={}){
            if(enabled!==true||!allowedOwnerChat(ctx)||typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128||typeof ctx.sender!=="string"||!ctx.sender||ctx.sender.length>128||typeof ctx.message.key.id!=="string"||!ctx.message.key.id||ctx.message.key.id.length>128)return {handled:false};
            const req=codyMode?liveRequestKind(ctx):requestKind(ctx);
            if(!req)return {handled:false};
            const key=scope(ctx),event=JSON.stringify([key,ctx.message.key.id]);
            if(busy){
                if(activeEvent===event||queuedEvents.has(event)||(seen.get(event)||0)>now())return {handled:true};
                if(req.kind!=="preview_click")return reply("Console ocupada. Tente novamente.");
                const s=sessions.get(key),saved=s?.previewMenus.get(req.token);
                if(!livePreviewMenus||!enableBridge||!directRuntime(ctx)||!directDelivery(ctx)||!s?.shell||!s.manager)return reply("Menu de teste indisponível.");
                if(s.expiresAt<=now()||!saved||saved.expiresAt<=now()||!saved.actions.has(req.action))return reply("Menu de teste expirado ou ação inválida.");
                if(clickQueue.length>=MAX_CLICK_QUEUE||clickQueue.filter(w=>w.key===key).length>=MAX_SCOPE_QUEUE)return reply("Fila de testes cheia. Tente novamente após as respostas pendentes.");
                queuedEvents.add(event);
                await new Promise(resume=>clickQueue.push({key,event,resume}));
            }else{
                busy=true;
                activeEvent=event;
            }
            try{
                await sweep();
                let s=sessions.get(key);
                if(seen.has(event))return {handled:true};
                if(req.kind==="inspect_message"){
                    if(seen.size>=MAX_SEEN)return reply("Limite de solicitações da console atingido.");
                    seen.set(event,now()+TTL);
                    return reply(inspectExpression(ctx,req.field,{now}));
                }
                // Explicit current-chat sends do not depend on the isolated JS worker.
                if(codyMode&&req.kind==="runtime"&&ctx.text.startsWith("$")){
                    let request;
                    try{request=parseSendSyntax(rawCode(ctx.text).source,{now});}catch{return reply("Sintaxe de envio inválida. Use m.chat e parâmetros literais.");}
                    if(request){
                        if(!enableBridge||!directDelivery(ctx))return reply("Envio direto indisponível nesta conversa.");
                        if(seen.size>=MAX_SEEN)return reply("Limite de solicitações da console atingido.");
                        seen.set(event,now()+TTL);
                        return deliveryResult(await bridge.sendDirect(ctx,request));
                    }
                }
                if(codyMode&&["runtime","pasted_command"].includes(req.kind)&&(!directRuntime(ctx)||typeof runDraft!=="function"))return reply("Executor isolado indisponível. Verifique a configuração do worker.");
                // Auto activation only enables isolated code paths; never the live WhatsApp bridge or publication.
                const autoAllowed=autoActivate===true&&directRuntime(ctx)&&typeof runDraft==="function";
                const autoRaw=autoAllowed&&(req.kind==="pasted_command"||req.kind==="runtime"&&/^[\x24~]/.test(ctx.text));
                const autoBuild=autoAllowed&&typeof generateCode==="function"&&req.kind==="runtime"&&/^\\[ \t]+ai[ \t]+(?:build|new)[ \t]+/.test(ctx.text);
                if(req.compact&&!s?.[req.python?"py":"js"]&&!autoRaw)return {handled:false};
                if(req.kind==="draft_alias"&&(!s?.shell||!s.manager))return autoAllowed?reply("Rascunho não encontrado nesta conversa."):{handled:false};
                if((autoRaw||autoBuild)&&!s){
                    if(sessions.size>=MAX_SESSIONS)return reply("Limite de sessões atingido.");
                    s=newSession();sessions.set(key,s);
                }
                if(req.kind==="preview_click"&&!s)return reply("Menu de teste expirado.");
                if(req.kind!=="control"&&!s)return consumeInactive===true?reply("Console desativada. Consulte "+ctx.prefix+"console status."): {handled:false};
                if(seen.size>=MAX_SEEN)return reply("Limite de solicitações da console atingido.");
                seen.set(event,now()+TTL);
                if(req.kind==="preview_click"){
                    if(!livePreviewMenus||!enableBridge||!directRuntime(ctx)||!directDelivery(ctx)||!s.shell||!s.manager)return reply("Menu de teste indisponível.");
                    const saved=s.previewMenus.get(req.token);
                    if(!saved||saved.expiresAt<=now()||!saved.actions.has(req.action))return reply("Menu de teste expirado ou ação inválida.");
                    s.expiresAt=now()+TTL;
                    return await runPreview(s,saved.name,[req.action],ctx,saved.hash);
                }
                if(autoRaw){
                    // Validate before setting the runtime flag. This is a per-session convenience only.
                    if(req.kind==="pasted_command"){s.js=true;}
                    else{const parsed=codyMode?rawCode(ctx.text):parseConsole(ctx.text);if(!parsed||!["javascript","javascript_async","python"].includes(parsed.language))return reply("Código inválido.");s[parsed.language==="python"?"py":"js"]=true;}
                    if(codyMode&&enableBridge&&directDelivery(ctx))s.wa=true;
                }
                if(autoBuild){await openShell(s,ctx);s.shell=true;}
                if(req.kind==="control"){
                    const [runtime,action,...rest]=req.args;
                    if(!req.args.length||(runtime==="status"&&!action))return reply(status(s));
                    if(runtime==="help"&&!action)return reply([
                        "Developer Console — ajuda",
                        ctx.prefix+"console status | js on/off | py on/off | shell on/off | wa on/off | close",
                        "$m.quoted | $m.quoted.text | $m.quoted.mtype | $m.chat | $m.sender — inspeção no privado",
                        "$ <JavaScript CommonJS> | $await ... | $const ... (modo async isolado)",
                        "~ <Python> | ~print(...) ",
                        ...(autoActivate?["JavaScript, Python e criação de rascunhos ativam a sessão automaticamente. WhatsApp real continua separado."]:[]),
                        "\\ ai context — contrato do projeto | \\ ai provider — catálogo Gemini (privado)",
                        "\\ ai new/edit <arquivo> + tarefa em nova linha",
                        "\\ ai build <arquivo> + JSON {task,cases}",
                        "\\ ai inspect/diagnose/fix <rascunho>",
                        "\\ ai test <rascunho> + JSON de casos",
                        "\\ ai fix-test <rascunho> + JSON de casos",
                        "\\ ai review <id> <página>",
                        "\\ ai last-code | last-run | last-rerun | last-diagnose | last-fix | last-edit — último rascunho",
                        "$nome argumentos — prévia isolada de um rascunho",
                        "$nome --compat — lista em botões quick_reply quando o cliente não renderiza a lista nativa",
                        "$module.exports = {...} — prévia de código colado sem argumentos",
                        "$args [\"15\"] + nova linha + código completo — prévia com argumentos",
                        "\\ git plan <rascunho> | git plan-review <id> | git plan-cancel <id> (privado)",
                        "\\ git branch-status — último resultado da criação (privado)",
                        "\\ git ci [número do PR e SHA] — validação do commit (privado)",
                        "\\ git publish <rascunho> + JSON de casos — teste e plano (privado)",
                        "\\ git recover <id> — consulta remota de branch e PRs (privado)",
                        "\\ agent plan <objetivo> | agent status | agent cancel <id> (privado)",
                        "\\ wa capabilities — verificar codificação local de mensagens (privado)",
                        "\\ agent resume <id> — preparar retomada de diagnóstico (privado)",
                        "\\ wa text/poll — operação revisável no chat",
                        "\\ wa poll-advanced <JSON> — validar configurações de enquete",
                        autoApplyDrafts?"Rascunhos são salvos diretamente após validação. Publicação em produção não é automática.":"Confirmações são exibidas na proposta. Código não é instalado automaticamente."
                    ].join("\n"));
                    if(runtime==="close"&&!action){
                        if(s)await close(key,s);
                        return reply("Console encerrada; rascunhos descartados.");
                    }
                    if(rest.length||!["js","py","shell","wa"].includes(runtime)||!["on","off"].includes(action))return reply("Uso: "+ctx.prefix+"console status | js on/off | py on/off | shell on/off | wa on/off | close");
                    if(action==="on"&&runtime==="wa"&&enableBridge!==true)return reply("Runtime WhatsApp indisponível.");
                    if(action==="on"&&["js","py"].includes(runtime)&&typeof runDraft!=="function")return reply("Worker isolado indisponível; runtime não ativado.");
                    if(!s&&action==="off")return reply(status(s));
                    if(!s){
                        if(sessions.size>=MAX_SESSIONS)return reply("Limite de sessões atingido.");
                        s=newSession();
                        sessions.set(key,s);
                    }
                    if(action==="on"&&runtime==="shell")await openShell(s,ctx);
                    if(action==="off"&&s.pending&&((runtime==="js"&&["javascript","javascript_async"].includes(s.pending.language))||(runtime==="py"&&s.pending.language==="python"))){
                        s.console.cancel(ctx,s.pending.id);s.pending=null;
                    }
                    if(action==="off"&&runtime==="shell"&&s.manager){
                        await s.manager.close();s.manager=null;s.terminal=null;s.agent=null;s.publication=null;s.diagnostic=null;s.latestDraft=null;s.lastPreview=null;s.previewMenus.clear();
                    }
                    if(action==="off"&&runtime==="wa"&&s.delivery){bridge.cancel(ctx,s.delivery.id);s.delivery=null;s.deliveryContext=null;}
                    s[runtime]=action==="on";s.expiresAt=now()+TTL;
                    if(!s.js&&!s.py&&!s.shell&&!s.wa)await close(key,s);
                    return reply(status(s));
                }
                s.expiresAt=now()+TTL;
                if(s.pending&&s.pending.expiresAt<=now())s.pending=null;
                if(s.delivery&&s.delivery.expiresAt<=now()){s.delivery=null;s.deliveryContext=null;}
                if(req.kind==="change_confirmar"||req.kind==="change_cancelar"){
                    if(!s.shell||!s.agent)return reply("Agente de código indisponível.");
                    if(req.kind==="change_cancelar")return reply(s.agent.cancel(ctx,req.id)?"Alteração cancelada.":"Proposta inexistente.");
                    const r=await s.agent.confirm(ctx,req.id);
                    if(s.latestDraft!==r.name)s.lastPreview=null;
                    s.latestDraft=r.name;
                    return reply("Rascunho atualizado: "+r.name+"\nSHA-256: "+r.hash+"\nNenhuma alteração na produção.");
                }
                if(ctx.text==="\\ wa capabilities"){
                    if(ctx.isGroup)return reply("Verificação de capacidades somente no privado.");
                    if(!s.shell)return reply("Ative o terminal para verificar as capacidades.");
                    try{return reply(formatCapabilities(await readCapabilities(ctx)));}
                    catch{return reply("Não consegui confirmar as capacidades locais de mensagens.");}
                }
                const agentPlan=/^\\[ \t]+agent[ \t]+plan[ \t]+([^\r\n]+)$/.exec(ctx.text);
                const agentResume=/^\\[ \t]+agent[ \t]+resume[ \t]+([a-f0-9]{32})$/.exec(ctx.text);
                const agentCancel=/^\\[ \t]+agent[ \t]+cancel[ \t]+([a-f0-9]{32})$/.exec(ctx.text);
                if(req.kind==="diagnostic_confirm"||agentPlan||agentResume||agentCancel||ctx.text==="\\ agent status"){
                    if(ctx.isGroup)return reply("Diagnóstico planejado somente no privado do dono.");
                    if(!s.shell||!s.diagnostic)return reply("Planejador de diagnósticos indisponível.");
                    try{
                        if(agentPlan){
                            let p;
                            try{p=s.diagnostic.prepare(ctx,agentPlan[1]);}
                            catch(e){
                                if(e?.message!=="unsupported_goal"||typeof selectDiagnosticTools!=="function")throw e;
                                p=await s.diagnostic.prepareNatural(ctx,agentPlan[1]);
                            }
                            return reply(formatDiagnosticPlan(p));
                        }
                        if(agentResume)return reply(formatDiagnosticPlan(s.diagnostic.prepareRecovery(ctx,agentResume[1])));
                        if(agentCancel)return reply(s.diagnostic.cancel(ctx,agentCancel[1])?"Diagnóstico cancelado.":"Plano inexistente ou expirado.");
                        if(req.kind==="diagnostic_confirm")return reply(formatDiagnosticResult(await s.diagnostic.confirm(ctx,req.id)));
                        const r=s.diagnostic.status(ctx);
                        return reply(r?formatDiagnosticResult(r):"Nenhum diagnóstico concluído nesta sessão.");
                    }catch(e){
                        const errors={recovery_unavailable:"Retomada indisponível, expirada ou já utilizada. Confira o resultado anterior.",invalid_selection:"Seleção da IA inválida; nenhuma ferramenta foi executada.",selector_unavailable:"Planejamento por IA indisponível; nenhuma ferramenta foi executada.",selector_incomplete:"Resposta incompleta da IA; nenhuma ferramenta foi executada.",selector_output_limit:"Resposta da IA excedeu o limite; nenhuma ferramenta foi executada.",unsupported_goal:"Objetivo não reconhecido. Use diagnóstico completo, diagnóstico da hospedagem, diagnóstico do GitHub ou diagnóstico do ping/menu/menuia/fig.",invalid_goal:"Objetivo inválido.",tool_unavailable:"Uma das ferramentas está indisponível. Nenhuma etapa iniciada.",invalid_confirmation:"Confirmação inválida ou expirada.",busy:"Já existe um diagnóstico pendente."};
                        if(Object.hasOwn(errors,e?.message))return reply(errors[e.message]);
                        throw e;
                    }
                }
                const recover=/^\\[ \t]+git[ \t]+recover[ \t]+([a-f0-9]{32})$/.exec(ctx.text);
                if(recover){
                    if(ctx.isGroup)return reply("Recuperação GitHub somente no privado.");
                    if(!s.shell||typeof queryPublicationRecovery!=="function")return reply("Recuperação GitHub indisponível.");
                    try{return reply(formatRecovery(await queryPublicationRecovery(ctx,recover[1])));}
                    catch{return reply("Não foi possível confirmar a publicação no GitHub. Nenhuma operação de escrita realizada.");}
                }
                const publish=/^\\[ \t]+git[ \t]+publish[ \t]+([^ \t\r\n]+)\r?\n([\s\S]+)$/.exec(ctx.text);
                if(publish){
                    if(ctx.isGroup)return reply("Publicação GitHub somente no privado.");
                    if(!s.shell||!s.publication||typeof runDraft!=="function")return reply("Planejador ou worker isolado indisponível.");
                    let cases;
                    try{if(Buffer.byteLength(publish[2])>4096)throw Error("invalid_cases");cases=validateCases(JSON.parse(publish[2]));}
                    catch{return reply("Casos inválidos. Informe JSON com args e expected.");}
                    try{
                        const p=await s.publication.prepare(ctx,publish[1],{cases});
                        return reply(formatPlan(p)+(typeof writePublicationBranch==="function"?"\nPara criar somente a branch proposta: confirmar branch "+p.id:""));
                    }catch(e){
                        if(e?.message==="publication_test_failed")return reply("Testes falharam ou não foram confirmados. Nenhum plano de publicação criado.");
                        throw e;
                    }
                }
                const ci=/^\\[ \t]+git[ \t]+ci(?:[ \t]+([1-9][0-9]{0,9})[ \t]+([a-f0-9]{40}))?$/.exec(ctx.text);
                if(ci){
                    if(ctx.isGroup)return reply("Consulta CI de publicação somente no privado.");
                    if(!s.shell||typeof queryPublicationCI!=="function")return reply("Consulta CI indisponível. Ative o terminal e configure o GitHub.");
                    const plan=s.publication?.branchStatus(ctx);
                    const target=ci[1]?{number:Number(ci[1]),commitSha:ci[2]}:plan?.publication==="pr_opened"?{number:plan.prNumber,commitSha:plan.commitSha,baseSha:plan.baseSha}:null;
                    if(!target)return reply("Informe o PR e o SHA exato: \\ git ci <número> <sha>");
                    if(plan?.publication==="pr_opened"&&target.number===plan.prNumber&&target.commitSha===plan.commitSha)target.baseSha=plan.baseSha;
                    try{return reply(formatCI(await queryPublicationCI(ctx,target)));}
                    catch{return reply("Não foi possível confirmar o CI agora. Nenhuma aprovação registrada.");}
                }
                if(req.kind==="pr_confirm"||req.kind==="commit_confirm"||req.kind==="branch_confirm"||ctx.text==="\\ git branch-status"){
                    if(ctx.isGroup)return reply("Operações GitHub de publicação somente no privado.");
                    if(!s.shell||!s.publication)return reply("Planejador GitHub indisponível.");
                    try{
                        if(req.kind==="pr_confirm"){
                            if(typeof writePublicationPR!=="function")return reply("Abertura de PRs desativada.");
                            const p=await s.publication.confirmPullRequest(ctx,req.id);
                            return reply(p.publication==="pr_opened"?"PR rascunho aberto: "+p.prUrl+"\nBase: "+p.base+"\nNenhum merge ou deploy realizado."+(typeof queryPublicationCI==="function"?"\nConsultar: \\ git ci ou \\ git ci "+p.prNumber+" "+p.commitSha:""):p.publication==="pr_aborted"?"PR não enviado: verificação prévia falhou.":"Abertura não confirmada. Verifique a branch no GitHub; não haverá nova tentativa automática.");
                        }
                        if(req.kind==="commit_confirm"){
                            if(typeof writePublicationCommit!=="function")return reply("Publicação de commits desativada.");
                            const p=await s.publication.confirmCommit(ctx,req.id);
                            return reply(p.publication==="committed"?"Commit publicado: "+p.commitSha+"\nBranch: "+p.branch+"\nArquivo: "+p.path+"\nNenhum PR ou merge realizado."+(typeof writePublicationPR==="function"?"\nPara abrir PR rascunho em até 120s: confirmar pr "+p.id:""):"Commit não confirmado: "+p.branch+"\nVerifique no GitHub; não haverá nova tentativa automática.");
                        }
                        if(req.kind==="branch_confirm"){
                            if(typeof writePublicationBranch!=="function")return reply("Criação de branches desativada.");
                            const p=await s.publication.confirmBranch(ctx,req.id);
                            return reply(p.publication==="branch_created"?"Branch criada: "+p.branch+"\nCommit base: "+p.baseSha+"\nNenhum arquivo ou PR criado."+(typeof writePublicationCommit==="function"?"\nPara publicar o rascunho revisado em até 120s: confirmar commit "+p.id:""):"Criação não confirmada: "+p.branch+"\nVerifique no GitHub; não haverá nova tentativa automática.");
                        }
                        const p=s.publication.branchStatus(ctx);
                        return reply(p?"Último resultado nesta sessão: "+p.publication+"\nBranch: "+p.branch+"\nBase planejada: "+p.baseSha+(p.commitSha?"\nCommit publicado: "+p.commitSha:"")+(p.prUrl?"\nPR: "+p.prUrl:""):"Nenhuma tentativa de criação nesta sessão.");
                    }catch(e){
                        const errors={invalid_pr_confirmation:"Confirmação de PR inválida ou expirada.",invalid_commit_confirmation:"Confirmação de commit inválida ou expirada.",base_conflict:"A branch base mudou. Prepare um novo plano.",draft_conflict:"O rascunho mudou. Prepare um novo plano.",invalid_confirmation:"Plano inexistente, expirado ou confirmação inválida.",unknown_plan:"Plano expirado.",remote_path_exists:"O caminho já existe no GitHub."};
                        if(Object.hasOwn(errors,e?.message))return reply(errors[e.message]);
                        throw e;
                    }
                }
                const publication=/^\\[ \t]+git[ \t]+(plan|plan-review|plan-cancel)[ \t]+([^ \t\r\n]+)$/.exec(ctx.text);
                if(publication){
                    if(ctx.isGroup)return reply("Planos de publicação do repositório são consultados no privado.");
                    if(!s.shell||!s.publication)return reply("Planejador GitHub indisponível. Ative o terminal e configure a consulta GitHub.");
                    try{
                        if(publication[1]==="plan"){const p=await s.publication.prepare(ctx,publication[2]);return reply(formatPlan(p)+(typeof writePublicationBranch==="function"?"\nPara criar somente a branch proposta: confirmar branch "+p.id:""));}
                        if(publication[1]==="plan-review")return reply(formatPlan(await s.publication.review(ctx,publication[2])));
                        return reply(s.publication.cancel(ctx,publication[2])?"Plano cancelado.":"Plano inexistente ou expirado.");
                    }catch(e){
                        const errors={remote_path_exists:"O caminho já existe na versão base do GitHub.",draft_conflict:"O rascunho mudou. Prepare um novo plano.",review_required:"O rascunho possui alertas estáticos. Revise antes de preparar o plano.",github_not_configured:"Consulta GitHub não configurada.",unknown_plan:"Plano inexistente ou expirado."};
                        if(Object.hasOwn(errors,e?.message))return reply(errors[e.message]);
                        throw e;
                    }
                }
                if(req.kind==="pasted_command"){
                    if(!s.shell&&!s.js)return reply("Ative o terminal ou JavaScript da console.");
                    if(!directRuntime(ctx)||typeof runDraft!=="function")return reply("Prévia isolada direta indisponível.");
                    let parsed;
                    try{parsed=parsePastedCommand(ctx.text);}catch(e){return reply(e?.message==="preview_invalid_args"?"Argumentos inválidos. Use $args [\"15\"] e, na linha seguinte, o código completo.":"Código inválido ou acima de 8 KiB.");}
                    const syntax=await checkSource(parsed.entry.source);
                    if(syntax.status!=="passed"||syntax.exitCode!==0)return reply(syntax.status==="failed"?"Sintaxe inválida. Nenhum código executado.":"Não consegui validar a sintaxe. Nenhum código executado.");
                    const t=now();
                    while(executions.length&&executions[0]<=t-TTL)executions.shift();
                    if(executions.length>=10)return reply("Limite de 10 execuções isoladas por 10 minutos atingido.");
                    executions.push(t);
                    let r;
                    try{r=await previewDraft(parsed.entry,parsed.args,runDraft);}catch(e){r=normalizeFailure(e);}
                    return previewResult(r,s,ctx);
                }
                if(req.kind==="draft_alias"){
                    const name="src/commands/member/"+req.name+".js";
                    if(!(await s.manager.list()).some(e=>e.name===name&&e.originalHash===null))return reply("Rascunho não encontrado nesta conversa.");
                    const compatibility=req.args.length===1&&req.args[0]==="--compat";
                    return await runPreview(s,name,compatibility?[]:req.args,ctx,undefined,{compatibility});
                }
                if(/^\\[ \t]+ai(?:[ \t]|$)/.test(ctx.text)){
                    if(!s.shell||!s.agent)return reply("Ative o terminal e configure o agente de código. Consulte "+ctx.prefix+"console help.");
                    const last=/^\\[ \t]+ai[ \t]+last-(code|run|rerun|diagnose|fix|edit)(?:\r?\n([\s\S]+))?$/.exec(ctx.text);
                    if(last){
                        if(!s.latestDraft)return reply("Ainda não há rascunho salvo nesta sessão.");
                        const entry=await s.manager.read(s.latestDraft);
                        if(entry.originalHash!==null)return reply("Somente rascunhos novos são elegíveis.");
                        const action=last[1];
                        if(action==="code"&&!last[2]){
                            if(Buffer.byteLength(entry.source)>8192)return reply("Código acima do limite de envio desta função.");
                            return reply("Aqui está o código completo do comando "+entry.name.split("/").pop()+":\n\n"+entry.source+"\n\nPara testar: $"+entry.name.split("/").pop().slice(0,-3)+" <argumentos>\nOu cole o código com $module.exports ou $args [\"15\"] antes do código.");
                        }
                        if(action==="run"&&last[2]){
                            let args;
                            try{args=validateArgs(JSON.parse(last[2]));}catch{return reply("Argumentos inválidos.");}
                            return await runPreview(s,entry.name,args,ctx);
                        }
                        if(action==="rerun"&&!last[2]){
                            if(s.lastPreview?.name!==entry.name)return reply("Ainda não há uma prévia anterior deste comando. Informe os argumentos primeiro.");
                            return await runPreview(s,entry.name,s.lastPreview.args,ctx);
                        }
                        if(action==="diagnose"&&!last[2]){
                            const r=await diagnoseDraft(entry.name,entry.source);
                            return reply(formatDiagnosis(r)+"\n"+formatArchitecture(r.architecture));
                        }
                        if(action==="fix"&&!last[2]||action==="edit"&&last[2]&&Buffer.byteLength(last[2])<=3000){
                            try{
                                const p=await s.agent.propose(ctx,{mode:action==="fix"?"fix":"edit",name:entry.name,task:last[2]||"Corrija os problemas detectados preservando o comportamento pretendido."});
                                if(p.applied===true)return draftResult(s,p);
                                return reply("Proposta revisada: "+p.name+"\nConfirme em até 120s: confirmar alteracao "+p.id);
                            }catch(e){
                                const errors={repair_no_findings:"Não encontrei problemas nos padrões analisados.",repair_no_improvement:"A correção não melhorou o diagnóstico. Rascunho preservado.",repair_regression:"A correção introduziu novos alertas. Rascunho preservado.",repair_unconfirmed:"Correção inconclusiva. Rascunho preservado.",syntax_failed:"A alteração não passou na sintaxe. Rascunho preservado.",no_change:"O código permanece igual."};
                                if(Object.hasOwn(errors,e?.message))return reply(errors[e.message]);
                                throw e;
                            }
                        }
                        return reply("Solicitação de rascunho inválida.");
                    }
                    if(ctx.text==="\\ ai provider"){
                        if(ctx.isGroup)return reply("Consulta de catálogo Gemini somente no privado do dono.");
                        if(s.providerProbeAt!==undefined&&now()-s.providerProbeAt<60000)return reply("Consulta de catálogo limitada a uma por minuto.");
                        s.providerProbeAt=now();
                        const r=await probeProvider();
                        return reply("Gemini — catálogo HTTP 200\nModelo configurado: "+r.model+"\nPresente na página consultada: "+(r.listed?"sim":"não")+"\nAlternativas revisadas listadas: "+(r.available.join(", ")||"nenhuma")+"\n"+(r.partial?"Catálogo paginado: resultado parcial.\n":"")+"Listagem não garante cota ou disponibilidade de geração. Nenhuma geração executada.");
                    }
                    if(ctx.text==="\\ ai context"){
                        const p=projectContext();
                        return reply("Project Context v"+p.schemaVersion+"\n"+p.moduleSystem+" | "+p.dependencies.whatsappSdk.package+" "+p.dependencies.whatsappSdk.lockedVersion+" (lockfile)\n"+p.commandContract.export+"\nContexto: "+Object.keys(p.commandContract.context).join(", ")+"\n"+p.commandContract.usage+"\nContrato revisado; não é inventário completo do projeto.");
                    }
                    const build=/^\\[ \t]+ai[ \t]+build[ \t]+([^ \t\r\n]+)\r?\n([\s\S]+)$/.exec(ctx.text);
                    if(build){
                        if(typeof runDraft!=="function")return reply("Worker isolado indisponível.");
                        let spec,cases;
                        try{
                            if(Buffer.byteLength(build[2])>8192)throw Error("invalid_spec");
                            spec=JSON.parse(build[2]);
                            if(!spec||Object.getPrototypeOf(spec)!==Object.prototype||Object.keys(spec).length!==2||typeof spec.task!=="string"||!spec.task.trim()||Buffer.byteLength(spec.task)>3000||!(Object.hasOwn(spec,"cases")||spec.autoCases===true))throw Error("invalid_spec");
                            if(Object.hasOwn(spec,"cases"))cases=validateCases(spec.cases);
                        }catch{return reply("Especificação inválida. Informe JSON com task e cases.");}
                        try{
                            const p=await s.agent.propose(ctx,{mode:"build",name:build[1],task:spec.task,cases,autoCases:spec.autoCases===true,onProgress:directRuntime(ctx)&&typeof onProgress==="function"?onProgress:undefined});
                            if(p.applied===true)return draftResult(s,p);
                            if(p.validationNote==="unsupported_test_suite")return reply("Rascunho preparado: "+p.name+"\nSintaxe aprovada; testes funcionais indisponíveis.\nRevise: \\ ai review "+p.id+" 1\nConfirme em até 120s: confirmar alteracao "+p.id);
                            return reply("Comando preparado: "+p.name+"\nSintaxe: aprovada\nAnálise estática: sem alertas reconhecidos\nTeste funcional: "+p.functional.afterStatus+"\nCasos solicitados: "+p.functional.caseCount+"\nTentativas: "+p.functional.attempts+"\nSHA-256: "+p.hash+"\nContexto simulado; não valida WhatsApp real.\nRevise: \\ ai review "+p.id+" 1\nConfirme em até 120s: confirmar alteracao "+p.id+"\nOu: cancelar alteracao "+p.id);
                        }catch(e){
                            const errors={command_path_exists:"O caminho já existe no projeto; criação recusada.",build_not_validated:"Não foi possível validar o comando nas duas tentativas. Nenhum rascunho criado.",functional_unconfirmed:"Teste indisponível ou inconclusivo. Nenhum rascunho criado."};
                            if(Object.hasOwn(errors,e?.message))return reply(errors[e.message]);
                            throw e;
                        }
                    }
                    const functional=/^\\[ \t]+ai[ \t]+(test|fix-test)[ \t]+([^ \t\r\n]+)\r?\n([\s\S]+)$/.exec(ctx.text);
                    if(functional){
                        if(typeof runDraft!=="function")return reply("Worker isolado indisponível.");
                        let cases;
                        try{
                            if(Buffer.byteLength(functional[3])>4096)throw Error("invalid_cases");
                            cases=validateCases(JSON.parse(functional[3]));
                        }catch{return reply("Casos inválidos. Informe uma lista JSON com args e expected (até 3 casos textuais; até 6 com expectedMenu de lista).");}
                        if(functional[1]==="test"){
                            const d=await s.manager.read(functional[2]);
                            if(d.originalHash!==null)return reply("Somente rascunhos novos são elegíveis.");
                            const r=await testCommand(d.source,cases,runDraft);
                            return reply("Teste funcional: "+r.label+"\nSuíte: "+r.suite+"\nCasos solicitados: "+r.caseCount+"\nSHA-256: "+r.sourceHash+"\nContexto simulado; não valida WhatsApp real.\nSaída não verificada:\n"+r.output.slice(0,1000));
                        }
                        try{
                            const p=await s.agent.propose(ctx,{mode:"fix-test",name:functional[2],task:"Corrija a falha nos casos funcionais definidos pelo dono. Preserve o comportamento pretendido.",cases});
                            if(p.applied===true)return draftResult(s,p);
                            return reply("Proposta de correção funcional: "+p.name+"\nTeste original: "+p.functional.beforeStatus+"\nTeste da proposta: "+p.functional.afterStatus+"\nCasos solicitados: "+p.functional.caseCount+"\nContexto simulado; resultado não garante segurança nem compatibilidade integral.\n"+formatDiagnosis(p.diagnosis)+"\n"+p.diff.slice(0,1800)+"\nRevise: \\ ai review "+p.id+" 1\nConfirme em até 120s: confirmar alteracao "+p.id+"\nOu: cancelar alteracao "+p.id);
                        }catch(e){
                            const errors={functional_already_passed:"Os casos já passaram; nenhuma correção proposta.",functional_still_failed:"A proposta não passou nos mesmos casos. Rascunho preservado.",functional_unconfirmed:"Não foi possível confirmar o teste. Rascunho preservado."};
                            if(Object.hasOwn(errors,e?.message))return reply(errors[e.message]);
                            throw e;
                        }
                    }
                    const diagnose=/^\\[ \t]+ai diagnose ([^ \t\r\n]+)$/.exec(ctx.text);
                    if(diagnose){
                        const draft=await s.manager.read(diagnose[1]);
                        if(draft.originalHash!==null)return reply("Somente rascunhos novos são elegíveis.");
                        const r=await diagnoseDraft(draft.name,draft.source);
                        return reply(formatDiagnosis(r)+"\n"+formatArchitecture(r.architecture));
                    }
                    const inspect=/^\\[ \t]+ai inspect ([^ \t\r\n]+)$/.exec(ctx.text);
                    if(inspect){
                        const draft=await s.manager.read(inspect[1]);
                        if(draft.originalHash!==null)return reply("Somente rascunhos novos são elegíveis.");
                        return reply(formatArchitecture(analyzeDraft(draft.name,draft.source)));
                    }
                    const review=/^\\[ \t]+ai review ([a-f0-9]{32}) ([1-8])$/.exec(ctx.text);
                    if(review){
                        const p=s.agent.review(ctx,review[1]),pages=p.source.match(/[\s\S]{1,1800}/gu)||[];
                        const i=Number(review[2])-1;
                        if(i>=pages.length)return reply("Página inexistente.");
                        return reply("Código proposto (não executado) — "+(i+1)+"/"+pages.length+"\n"+pages[i]);
                    }
                    const fix=/^\\[ \t]+ai[ \t]+fix[ \t]+([^ \t\r\n]+)(?:\r?\n([\s\S]+))?$/.exec(ctx.text);
                    const m=/^\\[ \t]+ai[ \t]+(new|edit)[ \t]+([^ \t\r\n]+)\r?\n([\s\S]+)$/.exec(ctx.text);
                    if(!m&&!fix)return reply("Uso: \\ ai new/edit <arquivo> seguido de nova linha com a tarefa, ou \\ ai fix <arquivo>.");
                    let p;
                    try{
                        p=await s.agent.propose(ctx,fix?{mode:"fix",name:fix[1],task:fix[2]||"Corrija os problemas do diagnóstico preservando o comportamento pretendido."}:{mode:m[1],name:m[2],task:m[3]});
                    }catch(e){
                        const errors={repair_no_findings:"Nenhum problema detectado nos padrões analisados; nenhuma correção proposta.",repair_no_improvement:"A proposta não reduziu os alertas. Rascunho preservado.",repair_regression:"A proposta introduziu novos alertas. Rascunho preservado.",repair_unconfirmed:"Não foi possível validar a correção estática. Rascunho preservado.",syntax_failed:"A proposta não passou na sintaxe. Rascunho preservado."};
                        if(Object.hasOwn(errors,e?.message))return reply(errors[e.message]);
                        throw e;
                    }
                    if(p.applied===true)return draftResult(s,p);
                    return reply("Proposta de código: "+p.name+"\nResumo da IA (não verificado): "+p.summary+"\nSintaxe: aprovada; testes funcionais não executados.\n"+formatArchitecture(p.architecture)+"\n"+formatDiagnosis(p.diagnosis)+(p.repair?"\nCorreção estática: "+p.repair.beforeSyntax+" → "+p.repair.afterSyntax+" | alertas/erros: "+p.repair.beforeFindings+" → "+p.repair.afterFindings+" (sem teste funcional)":"")+"\n+"+p.added+" / -"+p.removed+"\n"+p.diff.slice(0,1800)+"\nRevise o código completo: \\ ai review "+p.id+" 1\nConfirme em até 120s: confirmar alteracao "+p.id+"\nOu: cancelar alteracao "+p.id);
                }
                if(req.kind==="delivery_confirmar"||req.kind==="delivery_cancelar"){
                    if(!s.wa||!s.delivery||s.delivery.id!==req.id)return reply("Envio inexistente ou expirado.");
                    if(req.kind==="delivery_cancelar"){
                        bridge.cancel(ctx,req.id);s.delivery=null;s.deliveryContext=null;return reply("Envio cancelado.");
                    }
                    const r=await bridge.confirm(ctx,req.id);
                    s.delivery=null;s.deliveryContext=null;
                    return deliveryResult(r);
                }
                if(/^\\[ \t]+wa(?:[ \t]|$)/.test(ctx.text)){
                    if(!s.wa)return reply("Runtime WhatsApp desativado.");
                    const m=/^\\[ \t]+wa[ \t]+(text|poll-advanced|poll)[ \t]+([\s\S]+)$/.exec(ctx.text);
                    if(!m||Buffer.byteLength(m[2])>4000)return reply("Uso: \\ wa text <mensagem> | \\ wa poll <pergunta> | <opção 1> | <opção 2>");
                    const [kind,body]=m.slice(1);
                    let request;
                    if(kind==="text")request={operation:"send_text",arguments:{text:body}};
                    else if(kind==="poll-advanced"){
                        let poll;
                        try{poll=validateAdvancedPoll(JSON.parse(body),{now});}
                        catch{return reply("Configurações inválidas. Informe JSON com name, values, selectableCount e, opcionalmente, endDate (ISO UTC futuro), hideVoter e canAddOption.");}
                        let result;
                        try{result=await verifyPoll(structuredClone(poll),{now,ctx});}
                        catch{return reply("Não consegui confirmar a codificação desta enquete. Nenhum envio preparado.");}
                        if(result?.supported!==true)return reply("A biblioteca não preserva todas as configurações solicitadas na verificação local. Nenhuma enquete será enviada. Revise as capacidades com \\ wa capabilities.");
                        request={operation:"create_advanced_poll",arguments:poll};
                    }
                    else{
                        const [name,...values]=body.split("|").map(v=>v.trim());
                        request={operation:"create_poll",arguments:{name,values,selectableCount:1}};
                    }
                    if(directDelivery(ctx))return deliveryResult(await bridge.sendDirect(ctx,request));
                    const p=bridge.propose(ctx,request);
                    s.delivery={id:p.id,expiresAt:p.expiresAt};
                    // Keep only the minimal trusted scope needed to cancel a pending proposal.
                    s.deliveryContext={isOwner:ctx.isOwner,isGroup:ctx.isGroup,chat:ctx.chat,sender:ctx.sender,sessionId:ctx.sessionId,message:{key:{...ctx.message.key}}};
                    return reply("Prévia do envio nesta conversa:\n"+JSON.stringify(p.preview,null,2)+"\nConfirme em até 60s: confirmar envio "+p.id+"\nOu: cancelar envio "+p.id);
                }
                if(req.kind==="cancelar"){
                    if(!s.pending||s.pending.id!==req.id)return reply("Confirmação inexistente ou expirada.");
                    s.console.cancel(ctx,req.id);s.pending=null;return reply("Execução cancelada.");
                }
                if(req.kind==="confirmar"){
                    if(!s.pending||s.pending.id!==req.id)return reply("Confirmação inexistente ou expirada.");
                    const draft=s.console.confirm(ctx,req.id);s.pending=null;
                    if(typeof runDraft!=="function"||!(["javascript","javascript_async"].includes(draft.language)?s.js:s.py))return reply("Runtime indisponível.");
                    let r;
                    try{r=normalizeResult(await runDraft(draft));}catch(e){r=normalizeFailure(e);}
                    return reply([r.label,"Saída não verificada:",r.output||"(sem saída)",...(r.truncated?["[Saída truncada]"]:[])].join("\n"));
                }
                if(ctx.text.startsWith("\\")){
                    if(!s.shell)return reply("Terminal desativado.");
                    const match=draftPattern.exec(ctx.text);
                    if(match){
                        const [,op,name,hash,source]=match;
                        if((op==="edit")!==Boolean(hash))return reply("Rascunho inválido.");
                        const r=op==="new"?await s.manager.create(name,source):await s.manager.edit(name,hash,source);
                        if(s.latestDraft!==r.name)s.lastPreview=null;
                    s.latestDraft=r.name;
                        return reply("Rascunho salvo: "+r.name+"\nSHA-256: "+r.currentHash+"\nSem alteração na produção.");
                    }
                    const r=await s.terminal.execute(ctx);
                    return reply([r.label,r.output||"(sem saída)",...(r.truncated?["[Saída truncada]"]:[])].join("\n"));
                }
                const draft=codyMode?rawCode(ctx.text):parseConsole(ctx.text);
                if(!draft||!(["javascript","javascript_async"].includes(draft.language)?s.js:s.py))return reply("Runtime desativado.");
                if(directRuntime(ctx)){
                    if(["javascript","javascript_async"].includes(draft.language)){
                        let request;
                        try{request=parseSendSyntax(draft.source,{now});}catch{return reply("Sintaxe de envio não permitida. Use apenas m.chat e valores literais.");}
                        if(request){
                            if(!s.wa)return reply("Runtime WhatsApp desativado. Ative "+ctx.prefix+"console wa on.");
                            if(request.operation==="create_advanced_poll"){
                                let poll;
                                try{poll=validateAdvancedPoll(request.arguments,{now});}catch{return reply("Configurações de enquete inválidas.");}
                                let verified;
                                try{verified=await verifyPoll(structuredClone(poll),{now,ctx});}catch{return reply("Não consegui confirmar a codificação da enquete. Nada enviado.");}
                                if(verified?.supported!==true)return reply("A biblioteca não preserva todas as configurações solicitadas. Nenhuma enquete será enviada.");
                                request={operation:"create_advanced_poll",arguments:poll};
                            }
                            if(directDelivery(ctx))return deliveryResult(await bridge.sendDirect(ctx,request));
                            const p=bridge.propose(ctx,request);
                            s.delivery={id:p.id,expiresAt:p.expiresAt};
                            s.deliveryContext={isOwner:ctx.isOwner,isGroup:ctx.isGroup,chat:ctx.chat,sender:ctx.sender,sessionId:ctx.sessionId,message:{key:{...ctx.message.key}}};
                            return reply("Prévia do envio nesta conversa:\n"+JSON.stringify(p.preview,null,2)+"\nConfirme em até 60s: confirmar envio "+p.id+"\nOu: cancelar envio "+p.id);
                        }
                    }
                    if(typeof runDraft!=="function")return reply("Worker isolado indisponível.");
                    const t=now();
                    while(executions.length&&executions[0]<=t-TTL)executions.shift();
                    if(executions.length>=10)return reply("Limite de 10 execuções isoladas por 10 minutos atingido.");
                    executions.push(t);
                    if(codyMode&&draft.language==="javascript_async")draft.source=autoReturn(draft.source);
                    const hash=createHash("sha256").update(draft.source,"utf8").digest("hex");
                    return await executeDraft({...draft,hash});
                }
                const p=s.console.propose(ctx);s.pending=p;
                return reply("Rascunho "+p.language+" ("+p.bytes+" bytes)\nSHA-256: "+p.hash+"\nConfirme em até 60s: confirmar "+p.id+"\nA saída será visível nesta conversa.");
            }catch(e){
                if(e?.message==="busy_cooldown")return reply("Intervalo entre envios: aguarde 60 segundos após o último envio e tente novamente.");
                if(e?.message==="busy_pending_delivery")return reply("Existe um envio pendente. Confirme ou cancele a prévia anterior, ou aguarde sua expiração.");
                if(e?.message==="busy")return reply("Não foi possível concluir a operação: recurso ocupado. Tente novamente.");
                const safeErrors={
                    provider_bad_request:"Gemini recusou o formato da solicitação (HTTP 400).",
                    provider_auth:"Gemini recusou a autenticação ou permissão (HTTP 401/403).",
                    provider_model:"Modelo Gemini indisponível (HTTP 404).",
                    provider_rate_limit:"Limite ou cota da Gemini atingido (HTTP 429).",
                    provider_unavailable:"Serviço Gemini indisponível ou configuração ausente.",
                    provider_http_500:"Gemini retornou erro interno HTTP 500.",
                    provider_http_502:"Gemini retornou HTTP 502.",
                    provider_http_503:"Gemini temporariamente indisponível (HTTP 503).",
                    provider_http_504:"Gemini retornou HTTP 504 (tempo limite do servidor).",
                    provider_timeout:"Tempo limite de resposta da Gemini excedido.",
                    provider_network:"Falha na comunicação com a Gemini.",
                    provider_invalid_json:"A Gemini retornou uma resposta JSON inválida.",
                    provider_incomplete:"A Gemini não concluiu a geração.",
                    provider_output_limit:"A geração excedeu o limite de saída.",
                    invalid_generation:"A resposta da IA não contém o código e resumo esperados.",
                    unknown_file:"Rascunho não encontrado nesta sessão.",
                    preview_invalid_source:"Rascunho inválido para a prévia isolada.",
                    test_plan_invalid:"Não consegui elaborar casos distintos e válidos. Nenhum código foi salvo.",
                    test_plan_unsupported:"A tarefa não define respostas textuais determinísticas suficientes para testes automáticos. Descreva as entradas e saídas esperadas ou use rascunho sem testes.",
                    build_syntax_failed:"As duas tentativas terminaram sem sintaxe válida.",
                    build_contract_failed:"As tentativas não atenderam ao contrato do comando.",
                    build_review_failed:"A análise estática exigiu revisão do código gerado.",
                    build_cases_failed:"O código gerado não passou nos casos funcionais.",
                    functional_runner_unavailable:"Falha ao executar os testes no sandbox isolado.",
                    cleanup_unconfirmed:"Limpeza do sandbox não confirmada; execução bloqueada.",
                    project_context_mismatch:"Contrato local do projeto incompatível.",
                    architecture_unavailable:"Índice local de arquitetura indisponível.",
                    execution_unavailable:"Verificador de sintaxe indisponível.",
                    already_exists:"Já existe um rascunho com esse nome.",
                    invalid_source:"Código inválido ou acima do limite.",
                    invalid_request:"Solicitação de desenvolvimento inválida."
                };
                const code=typeof e?.message==="string"&&Object.hasOwn(safeErrors,e.message)?e.message:"unexpected";
                // Never log raw provider/worker errors, prompts, code, chat identifiers or credentials.
                console.error("[IA:console] failure",code);
                if(code!=="unexpected")return reply(safeErrors[code]+" ["+code+"]");
                return reply("Não foi possível concluir a operação da console. [unexpected]");
            }
            finally{release();}
        }
    });
}
// Only reviewed, validated output objects from the router reach this transport.
async function deliverPreviewMessages(ctx,messages,{sendMenu=sendDraftMenu,sendMedia=sendDraftMedia,groupAllowed=process.env.BOT_DEV_GROUP_RUNTIME==="true"}={}){
    if(!allowedOwnerChat(ctx)||!(ctx.isGroup===false&&ctx.sender===ctx.chat||ctx.isGroup===true&&groupAllowed&&ctx.sender===ctx.message.key.participant)||typeof ctx.sock?.sendMessage!=="function")return;
    for(const message of messages){
        if(message.type==="text"){await ctx.sock.sendMessage(ctx.chat,{text:message.text});continue;}
        if(message.type==="media"){
            try{await sendMedia(ctx,message.media);}catch{await ctx.sock.sendMessage(ctx.chat,{text:"Não foi possível confirmar o envio da mídia. Não será repetido automaticamente."});break;}
            continue;
        }
        if(message.type!=="menu")return;
        const send=menu=>sendMenu({...ctx,command:message.command},menu,{previewToken:message.token});
        if(message.menu.rows){
            // A relay acknowledgment does not prove that the receiving client rendered single_select.
            // The visible companion is intentional, not a second execution or an automatic retry.
            const alternatives=message.menu.rows.map(row=>row.label+" — $"+message.command+" "+row.id).join("\n");
            await ctx.sock.sendMessage(ctx.chat,{text:message.menu.text+"\n\n"+alternatives+(message.compatibility?"":"\n\nSe a lista nativa não aparecer: $"+message.command+" --compat")});
            try{
                if(message.compatibility){
                    const rows=message.menu.rows,total=Math.ceil(rows.length/3);
                    for(let i=0;i<total;i++)await send({text:message.menu.text+" ("+(i+1)+"/"+total+")",buttons:rows.slice(i*3,i*3+3).map(({id,label})=>({id,label}))});
                }else await send(message.menu);
                console.info("[IA:console] list relay submitted",message.compatibility?"quick_reply":"single_select");
            }catch{
                console.warn("[IA:console] list relay unconfirmed");
                await ctx.sock.sendMessage(ctx.chat,{text:"Não foi possível confirmar o envio interativo. As opções em texto acima continuam disponíveis."});
            }
            continue;
        }
        try{await send(message.menu);}
        catch{await ctx.sock.sendMessage(ctx.chat,{text:"Não foi possível confirmar o envio do menu. "+formatPreviewMessage(message)});break;}
    }
}
const PROGRESS_TEXT=Object.freeze({
    planning:"Vou planejar os testes do comando.",
    generating:"Estou criando o código.",
    testing:"Código gerado. Executando os testes isolados.",
    repairing:"Encontrei um problema. Vou corrigir e testar novamente.",
    draft_only:"Não há uma suíte compatível. Vou criar um rascunho sem afirmar que foi testado."
});
async function sendBuildProgress(ctx,stage,{groupAllowed=process.env.BOT_DEV_GROUP_RUNTIME==="true",timeoutMs=3000}={}){
    if(!Object.hasOwn(PROGRESS_TEXT,stage)||!allowedOwnerChat(ctx)||!(ctx.isGroup===false&&ctx.sender===ctx.chat||ctx.isGroup===true&&groupAllowed&&ctx.sender===ctx.message.key.participant)||typeof ctx.sock?.sendMessage!=="function")return false;
    let timer;
    try{
        await Promise.race([Promise.resolve().then(()=>ctx.sock.sendMessage(ctx.chat,{text:PROGRESS_TEXT[stage]})),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("progress_timeout")),timeoutMs);})]);
        return true;
    }catch{return false;}
    finally{clearTimeout(timer);}
}
let router,routerInit;
async function processConsoleMessage(ctx){
    if(process.env.BOT_DEV_CONSOLE!=="true")return false;
    // Group sandbox access requires explicit deployment opt-in.
    if(ctx.isGroup&&!groupRuntimeEnabled()){
        if(ctx.isOwner===true&&liveRequestKind(ctx)){await ctx.reply("Console com sandbox disponível somente no privado.");return true;}
        return false;
    }
    if(!router){
        if(!routerInit)routerInit=(async()=>{
        let runDraft;
        try{runDraft=await configuredWorkerAsync();}catch{/* Fail closed; no fallback execution on the WhatsApp host. */}
        const initialized=createConsoleRouter({codyMode:true,enabled:true,autoApplyDrafts:true,autoActivate:true,livePreviewMenus:true,runDraft,verifyPoll:verifyRuntimePoll,preparePollDelivery:prepareRuntimePoll,directPrivateRuntime:Boolean(runDraft),directPrivateDelivery:process.env.BOT_DEV_WHATSAPP_BRIDGE==="true",directGroupRuntime:Boolean(runDraft)&&groupRuntimeEnabled(),directGroupDelivery:groupRuntimeEnabled()&&process.env.BOT_DEV_WHATSAPP_BRIDGE==="true",consumeInactive:true,diagnosticRegistry:process.env.BOT_DEV_ORCHESTRATOR==="true"?require("./aiCommandRegistry").getRegistry():undefined,selectDiagnosticTools:process.env.BOT_DEV_ORCHESTRATOR==="true"&&process.env.BOT_DEV_ORCHESTRATOR_AI==="true"&&process.env.GEMINI_API_KEY?selectWithGemini:undefined,lookupPublicationBase:process.env.BOT_DEV_GITHUB_PLAN==="true"?lookupBase:undefined,writePublicationBranch:process.env.BOT_DEV_GITHUB_BRANCH==="true"&&process.env.BOT_GITHUB_WRITE_TOKEN?createBranch:undefined,writePublicationCommit:process.env.BOT_DEV_GITHUB_COMMIT==="true"&&process.env.BOT_GITHUB_WRITE_TOKEN?writeCommit:undefined,writePublicationPR:process.env.BOT_DEV_GITHUB_PR==="true"&&process.env.BOT_GITHUB_WRITE_TOKEN?openPullRequest:undefined,queryPublicationCI:process.env.BOT_DEV_GITHUB_PLAN==="true"&&process.env.BOT_GITHUB_READ_TOKEN?monitorCI:undefined,queryPublicationRecovery:process.env.BOT_DEV_GITHUB_PLAN==="true"&&process.env.BOT_GITHUB_READ_TOKEN?recoverPublication:undefined,generateCode:process.env.BOT_DEV_CODE_AGENT==="true"&&process.env.GEMINI_API_KEY?generateDraft:undefined,enableBridge:process.env.BOT_DEV_WHATSAPP_BRIDGE==="true"});
        // Cleanup idle workspaces even when no new console message arrives.
        const timer=setInterval(()=>{initialized.sweepExpired().catch(()=>{});},30000);
        timer.unref();
        return initialized;
        })();
        router=await routerInit;
    }
    const r=await router.handle(ctx,{onProgress:stage=>sendBuildProgress(ctx,stage,{groupAllowed:groupRuntimeEnabled()})});
    if(!r.handled)return false;
    if(r.messages){await deliverPreviewMessages(ctx,r.messages,{groupAllowed:groupRuntimeEnabled()});return true;}
    if(r.text){
        // Exact owner origin already independently authorized by the handler.
        // Preserve executable snippets and output instead of applying decorative typography.
        if(allowedOwnerChat(ctx)&&(ctx.isGroup===false&&ctx.sender===ctx.chat||ctx.isGroup===true&&groupRuntimeEnabled()&&ctx.sender===ctx.message.key.participant)&&typeof ctx.sock?.sendMessage==="function")await ctx.sock.sendMessage(ctx.chat,{text:r.text},{quoted:ctx.message});
        else await ctx.reply(r.text);
    }
    return true;
}
module.exports={createConsoleRouter,processConsoleMessage,requestKind,liveRequestKind,deliverPreviewMessages,sendBuildProgress};
