"use strict";
const {allowed}=require("./aiDeveloperInspector");
const {missionReceipts,missionQuery,recoveryRequest}=require("./aiMissionReceipts");
const {resolveGoal,previewGoal}=require("./aiDiagnosticGoals");
const {snapshot}=require("./aiHostingStatus");
const {interpretResources}=require("./aiDiagnosticInterpretation");
const {catalogFor,validateSelection,validateGoal}=require("./aiToolSelection");
const {createDiagnosticReaders,diagnosticGoal}=require("./aiNaturalToolReaders");
function normalize(s){return s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();}
function hostingGoal(text,botName){
    if(typeof text!=="string"||Buffer.byteLength(text)>300||/[\r\n\u0000-\u001f]/.test(text))return null;
    let t=normalize(text).replace(/^(?:ei|oi|opa|e ai|fala)[ ,!:\-]+/,"");
    const name=normalize(String(botName||""));
    if(name&&t.startsWith(name)&&/^[ ,!:\-]/.test(t.slice(name.length)))t=t.slice(name.length).replace(/^[ ,!:\-]+/,"");
    t=t.replace(/^@\d{5,20}[ ,!:\-]+/,"").replace(/[.!?]+$/,"").trim();
    // Explicit read requests only; never interpret arbitrary prose as permission.
    if(!/^(?:quero saber|queria saber|me (?:diz|diga|mostra|mostre|informa|informe)|(?:mostra|mostre|consulta|consulte|verifica|verifique|checa|cheque|qual|quanto|como esta|diagnostico|diagnosticar))\b/.test(t))return null;
    if(/\b(?:nao|nunca|exemplo|hipotetico|simula|simule|reinic\w*|deslig\w*|alter\w*|apag\w*|delet\w*|instal\w*|execut\w*|publique|token|senha|credencial|segredo|chave)\b/.test(t)||/[;{}<>"\x60]/.test(t))return null;
    if(!/\b(?:servidor|hospedagem|processo|bot|node|nodejs|node\.js|ram|heap|uptime)\b/.test(t))return null;
    const ids=[];
    if(/\b(?:memoria|ram|heap|recursos|cpu)\b/.test(t))ids.push("hosting_resources");
    if(/\bversao\b/.test(t))ids.push("hosting_version");
    if(/\b(?:uptime|status|tempo ligado|tempo de atividade)\b/.test(t))ids.push("hosting_status");
    return ids.length?ids:null;
}
function createNaturalDiagnostics({registry,readHosting=snapshot,readTool=createDiagnosticReaders(),selectTools,receipts=missionReceipts,botName=()=>""}={}){
    let active=0;
    const busy=new Set();
    return async function naturalDiagnostics(ctx){
        const view=missionQuery(ctx?.text);
        if(view){
            const text=receipts.report(ctx,view);
            return text===null?{text:"O histórico de diagnóstico fica disponível no privado do dono.",provider:"local",diagnostic:true}:{text,provider:"local",diagnostic:true};
        }
        const recovery=recoveryRequest(ctx?.text);
        const name=botName();
        const goal=resolveGoal(ctx?.text,name);
        const ids=[...new Set([...(hostingGoal(ctx?.text,name)||[]),...(diagnosticGoal(ctx?.text,name)||[])])];
        const explicitPlan=typeof ctx?.text==="string"&&/^(?:diagnóstico|diagnostico|diagnosticar)\s+(?:completo|do bot|geral|integrado)(?:[.!?])?$/iu.test(ctx.text.trim());
        if(!recovery&&!goal&&!ids.length&&!explicitPlan)return null;
        const reply=text=>({text,provider:"local",diagnostic:true});
        // The handler independently verifies the origin for this new path.
        if(!allowed(ctx)||ctx.sender!==ctx.chat||ctx.naturalOwnerVerified!==true)return reply("As consultas de diagnóstico ficam disponíveis no privado do dono.");
        const key=JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);
        if(active>=2||busy.has(key))return reply("Já existe uma consulta de diagnóstico em andamento.");
        busy.add(key);active++;
        let mission;
        try{
            let steps,indices,selectedIds;
            const catalog=catalogFor(registry.list(ctx));
            if(recovery){
                const retry=receipts.recover(ctx,catalog);
                if(!retry.record){
                    const messages={missing:"Não tenho um diagnóstico recuperável recente.",busy:"O diagnóstico ainda está em andamento.",used:"A retomada deste diagnóstico já foi utilizada ou não é uma nova mensagem.",complete:"Todas as consultas já têm resultado confirmado. Não repeti nenhuma.",unavailable:"Uma consulta pendente está indisponível. Nenhuma consulta foi repetida.",forbidden:"Não posso recuperar este diagnóstico neste contexto."};
                    return reply(messages[retry.code]||"Não consegui recuperar o diagnóstico.");
                }
                mission=retry.record;steps=retry.steps;indices=retry.indices;
            }else{
            try{
                const selection=goal?{steps:goal.steps}:explicitPlan&&!ids.length?(typeof selectTools==="function"?await selectTools({goal:validateGoal(ctx.text),catalog:structuredClone(catalog)}):{steps:["hosting_status","hosting_resources","github_ci","update"]}):{steps:ids};
                steps=validateSelection(selection,catalog);selectedIds=selection.steps;
            }catch{return reply("Não consegui confirmar as ferramentas de diagnóstico disponíveis ou o pedido excede quatro consultas. Nenhuma consulta realizada.");}
            if(goal?.preview)return reply(previewGoal(goal,steps));
            mission=receipts.begin(ctx,steps,{ids:selectedIds});
            indices=steps.map((_,i)=>i);
            }
            const hostingOnly=steps.every(s=>s.name==="query_hosting");
            const lines=[hostingOnly?"Consultei o processo do bot:":"Consultei os dados solicitados:"];
            let completed=0,findings=0;
            for(const [index,s] of steps.entries()){
                try{
                    if(!allowed(ctx)||ctx.sender!==ctx.chat||ctx.naturalOwnerVerified!==true||!registry.list(ctx).some(d=>d.name===s.name))throw Error("unavailable");
                    if(s.name!=="query_hosting"){
                        const result=await readTool(ctx,s);
                        if(!Array.isArray(result?.lines)||!result.lines.length||result.lines.length>12||result.lines.some(l=>typeof l!=="string"||l.length>600))throw Error("invalid_result");
                        lines.push("",s.label+":",...result.lines);
                        if(result.finding===true)findings++;
                        receipts.mark(mission,indices[index],result.finding===true?"finding":"checked");
                        completed++;
                        continue;
                    }
                    const view=s.arguments.view;
                    let result,recovered=false;
                    try{result=await readHosting(ctx,view);}
                    catch(e){
                        // Only these explicit transient OS read errors justify one retry of a pure snapshot.
                        if(!["EAGAIN","EINTR"].includes(e?.code))throw e;
                        if(!allowed(ctx)||ctx.naturalOwnerVerified!==true||!registry.list(ctx).some(d=>d.name===s.name))throw Error("unavailable");
                        result=await readHosting(ctx,view);
                        recovered=true;
                    }
                    if(result?.view!==view||!Array.isArray(result.lines)||!result.lines.length||result.lines.length>10||result.lines.some(l=>typeof l!=="string"||l.length>300))throw Error("invalid_result");
                    lines.push("",s.label+":",...result.lines);
                    if(recovered)lines.push("consulta recuperada após falha temporária.");
                    if(view==="resources")lines.push(...interpretResources(result.evidence));
                    completed++;
                    receipts.mark(mission,indices[index],"checked");
                }catch{
                    receipts.mark(mission,indices[index],"unconfirmed");
                    lines.push("",s.label+": não consegui confirmar esta consulta.");
                    // Hosting views are independent; missing evidence is not a reason to skip other requested reads.
                    continue;
                }
            }
            if(!completed)lines[0]=hostingOnly?"Não consegui obter os dados do processo.":"Não consegui obter os dados solicitados.";
            else if(completed!==steps.length)lines[0]=hostingOnly?"Consegui consultar parte dos dados do processo:":"Consegui consultar parte dos dados solicitados:";
            if(recovery)lines.push("","Retomada: "+completed+"/"+steps.length+" consultas pendentes confirmadas nesta tentativa. As consultas anteriormente confirmadas não foram repetidas; os registros antigos podem estar desatualizados.");
            if(goal)lines.push("",goal.limit);
            if(findings)lines.push("Encontrei "+findings+" verificação(ões) de sintaxe com falha; nenhuma correção aplicada.");
            return reply(lines.join("\n"));
        }finally{receipts.finish(mission);busy.delete(key);active--;}
    };
}
module.exports={hostingGoal,createNaturalDiagnostics};
