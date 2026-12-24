"use strict";
const {allowed}=require("./aiDeveloperInspector");
const SAFE=Object.freeze({
    inspect_code:{key:"target",values:["ping","menu","menuia","fig"]},
    check_code_syntax:{key:"target",values:["ping","menu","menuia","fig"]},
    query_hosting:{key:"view",values:["status","resources","version"]},
    query_github:{key:"view",values:["repo","branches","commits","ci"]},
    check_update:{key:null,values:[]}
});
const MAX_STEPS=3;
function valid(request){
    if(!request||!Object.hasOwn(SAFE,request.name)||!request.arguments||typeof request.arguments!=="object"||Array.isArray(request.arguments))return false;
    const rule=SAFE[request.name],args=request.arguments;
    return rule.key?Object.keys(args).length===1&&Object.hasOwn(args,rule.key)&&rule.values.includes(args[rule.key]):Object.keys(args).length===0;
}
function parseSequence(text,botName,directCall){
    const value=String(text||"").trim();
    if(value.length>4000)return null;
    const parts=value.split(/\s+(?:e\s+depois|e\s+então|e)\s+/iu);
    if(parts.length===1)return null;
    const requests=parts.map(part=>directCall(part,botName));
    if(!requests.some(Boolean))return null;
    if(parts.length>MAX_STEPS||requests.some(r=>!valid(r)))return {invalid:true};
    const keys=requests.map(r=>JSON.stringify([r.name,r.arguments]));
    if(new Set(keys).size!==keys.length)return {invalid:true};
    return {requests};
}
function createOrchestrator({registry,directCall,botName}){
    let active=0;
    const busy=new Set();
    return async function orchestrate(ctx,declarations){
        const parsed=parseSequence(ctx.text,botName(),directCall);
        if(!parsed)return null;
        const reply=text=>({text,provider:"local"});
        if(!allowed(ctx))return reply("Consultas encadeadas estão disponíveis somente no privado do dono.");
        if(parsed.invalid)return reply("Posso encadear até três consultas distintas de diagnóstico. Reformule o pedido com operações disponíveis.");
        const requests=parsed.requests;
        if(requests.some(r=>!declarations.some(d=>d.name===r.name)))return reply("Uma das consultas não está disponível. Nenhuma etapa foi iniciada.");
        const key=JSON.stringify([ctx.sessionId||"",ctx.chat,ctx.sender]);
        if(active>=2||busy.has(key))return reply("Já existe um diagnóstico em andamento. Tente novamente após a conclusão.");
        busy.add(key);active++;
        let done=0;
        try{
            for(const request of requests){
                // Re-check availability for each step. No additional model planning or retries.
                if(!registry.list(ctx).some(d=>d.name===request.name))return reply("Diagnóstico interrompido: "+done+"/"+requests.length+" consultas concluídas. Uma ferramenta ficou indisponível.");
                let result;
                try{result=await registry.execute({...ctx,customReactionSent:false,customReactionEmoji:null},request);}
                catch{return reply("Diagnóstico interrompido: "+done+"/"+requests.length+" consultas concluídas. Não consegui confirmar a etapa seguinte; não vou repetir automaticamente.");}
                if(result?.status!=="completed")return reply("Diagnóstico interrompido: "+done+"/"+requests.length+" consultas concluídas. A etapa seguinte falhou ou não foi confirmada.");
                done++;
            }
            return reply("Diagnóstico concluído: "+done+"/"+requests.length+" consultas executadas. Confira os relatórios acima.");
        }finally{busy.delete(key);active--;}
    };
}
module.exports={parseSequence,createOrchestrator};
