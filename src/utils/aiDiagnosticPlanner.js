"use strict";
const crypto=require("node:crypto");
const {allowed}=require("./aiDeveloperInspector");
const {catalogFor,validateSelection,validateGoal}=require("./aiToolSelection");
const TTL=120000;
const step=(name,args,label)=>({name,arguments:args,label});
function selectSteps(goal){
    if(typeof goal!=="string"||Buffer.byteLength(goal)>300||!goal.trim())throw Error("invalid_goal");
    const text=goal.trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").replace(/[.!?]+$/,"");
    const command=/^(?:diagnostico|diagnosticar|analise|analisar)(?: (?:do|de|o))?(?: comando)? (ping|menuia|menu|fig)$/.exec(text);
    if(command)return [step("inspect_code",{target:command[1]},"Inspecionar código"),step("check_code_syntax",{target:command[1]},"Verificar sintaxe")];
    if(/^(?:diagnostico|diagnosticar|verificar)(?: (?:da|a))? hospedagem$/.test(text))return [step("query_hosting",{view:"status"},"Status local"),step("query_hosting",{view:"resources"},"Recursos do processo"),step("query_hosting",{view:"version"},"Versão em execução")];
    if(/^(?:diagnostico|diagnosticar|verificar)(?: (?:do|o))? (?:github|repositorio)$/.test(text))return [step("query_github",{view:"repo"},"Metadados do repositório"),step("query_github",{view:"commits"},"Commits recentes"),step("query_github",{view:"ci"},"Workflows recentes")];
    if(/^(?:diagnostico completo|diagnosticar o bot|verificar estado do bot)$/.test(text))return [step("query_hosting",{view:"status"},"Status local"),step("query_hosting",{view:"resources"},"Recursos do processo"),step("query_github",{view:"ci"},"Workflows recentes"),step("check_update",{},"Consultar versão candidata")];
    throw Error("unsupported_goal");
}
function scope(ctx){
    if(!allowed(ctx)||ctx.sender!==ctx.chat||typeof ctx.sessionId!=="string"||!ctx.sessionId||ctx.sessionId.length>128||typeof ctx.message.key.id!=="string"||!ctx.message.key.id)throw Error("forbidden");
    return JSON.stringify([ctx.sessionId,ctx.chat,ctx.sender]);
}
function createDiagnosticPlanner(ctx,{registry,now=Date.now,selectTools}={}){
    const owner=scope(ctx);
    if(typeof registry?.list!=="function"||typeof registry.execute!=="function")throw Error("registry_unavailable");
    let pending=null,active=false,last=null;
    function auth(c){
        if(scope(c)!==owner)throw Error("forbidden");
        if(pending&&pending.expiresAt<=now())pending=null;
    }
    function available(c,steps){
        const names=new Set(registry.list(c).map(d=>d.name));
        return steps.every(s=>names.has(s.name));
    }
    function store(current,goal,steps){
        if(!available(current,steps))throw Error("tool_unavailable");
        pending={id:crypto.randomBytes(16).toString("hex"),goal:goal.trim(),steps,origin:current.message.key.id,expiresAt:now()+TTL};
        const {origin,...p}=pending;
        return structuredClone(p);
    }
    return Object.freeze({
        async prepareNatural(current,goal){
            auth(current);
            if(active||pending)throw Error("busy");
            goal=validateGoal(goal);
            if(typeof selectTools!=="function")throw Error("selector_unavailable");
            const catalog=catalogFor(registry.list(current));
            if(!catalog.length)throw Error("tool_unavailable");
            active=true;
            try{
                const output=await selectTools({goal,catalog:structuredClone(catalog)});
                const steps=validateSelection(output,catalog);
                auth(current);
                return store(current,goal,steps);
            }finally{active=false;}
        },
        prepare(current,goal){
            auth(current);
            if(active||pending)throw Error("busy");
            const steps=selectSteps(goal);
            return store(current,goal,steps);
        },
        async confirm(current,id){
            auth(current);
            if(active||!pending||pending.id!==id||pending.origin===current.message.key.id||current.text!=="confirmar diagnostico "+id)throw Error("invalid_confirmation");
            const p=pending;pending=null;active=true;
            const results=p.steps.map(s=>({label:s.label,status:"not_started"}));
            try{
                if(!available(current,p.steps)){
                    return last={id,status:"interrupted",results:structuredClone(results),reason:"tool_unavailable"};
                }
                for(let i=0;i<p.steps.length;i++){
                    const {name,arguments:args}=p.steps[i];
                    if(!available(current,[p.steps[i]])){
                        results[i].status="unavailable";break;
                    }
                    try{
                        const r=await registry.execute({...current,customReactionSent:false,customReactionEmoji:null},{name,arguments:structuredClone(args)});
                        results[i].status=r?.status==="completed"?"completed":r?.status==="handled_error"?"failed":"unconfirmed";
                    }catch{results[i].status="unconfirmed";}
                    if(results[i].status!=="completed")break;
                }
                last={id,status:results.every(r=>r.status==="completed")?"completed":"interrupted",results:structuredClone(results)};
                return structuredClone(last);
            }finally{active=false;}
        },
        cancel(current,id){auth(current);if(active||pending?.id!==id)return false;pending=null;return true;},
        status(current){auth(current);return last?structuredClone(last):null;}
    });
}
function formatPlan(p){
    return ["Plano de diagnóstico — somente leitura",...p.steps.map((s,i)=>(i+1)+". "+s.label+" ["+s.name+(Object.keys(s.arguments).length?": "+Object.values(s.arguments).join(", "):"")+"]"),"Confirme em até 120s: confirmar diagnostico "+p.id,"Ou: \\ agent cancel "+p.id,"Nenhuma ferramenta executada ainda."].join("\n");
}
function formatResult(r){
    const labels={completed:"concluída",failed:"falhou",unconfirmed:"não confirmada",unavailable:"indisponível",not_started:"não iniciada"};
    return ["Diagnóstico "+(r.status==="completed"?"concluído":"interrompido"),...r.results.map((s,i)=>(i+1)+". "+s.label+": "+labels[s.status]),"Conclusão indica execução das consultas, não aprovação geral do projeto."].join("\n");
}
module.exports={selectSteps,createDiagnosticPlanner,formatPlan,formatResult};
