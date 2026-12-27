"use strict";
const {allowed}=require("./aiDeveloperInspector");
const {buildNative,table}=require("./aiRichMessages");
const QUESTION="Capability probe",OPTIONS=["Alpha","Beta"];
function pollObject(message){
    const entries=Object.keys(message||{}).filter(k=>/^pollCreationMessage(?:V[0-9]+)?$/.test(k)&&message[k]);
    if(entries.length!==1)throw Error("unsupported_poll");
    return message[entries[0]];
}
function roundTrip(lib,message){
    const codec=lib?.proto?.Message;
    if(typeof codec?.fromObject!=="function"||typeof codec.encode!=="function"||typeof codec.decode!=="function")throw Error("missing_codec");
    return codec.decode(codec.encode(codec.fromObject(message)).finish());
}
function assertPoll(p,count){
    if(p?.name!==QUESTION||!Array.isArray(p.options)||JSON.stringify(p.options.map(o=>o.optionName))!==JSON.stringify(OPTIONS)||p.selectableOptionsCount!==count)throw Error("poll_fields_lost");
}
const supported=(value)=>value?"encoded":"not_verified";
async function probeCapabilities({baileys,now=Date.now}={}){
    const lib=baileys||require("@whiskeysockets/baileys");
    const result={basicPoll:"not_verified",multiPoll:"not_verified",pollExpiry:"not_verified",pollVoterPrivacy:"not_verified",pollAddOption:"not_verified",nativeTable:"not_verified",quickReplySchema:"not_verified",listSchema:"not_verified",delivery:"not_tested"};
    async function poll(extra,count=1){
        if(typeof lib.generateWAMessageContent!=="function")throw Error("missing_generator");
        const message=await lib.generateWAMessageContent({poll:{name:QUESTION,values:[...OPTIONS],selectableCount:count,...extra}},{});
        const p=pollObject(roundTrip(lib,message));
        assertPoll(p,count);
        return p;
    }
    async function probe(key,fn){try{result[key]=supported(await fn());}catch{/* Never infer support from absence of a thrown error. */}}
    await probe("basicPoll",async()=>{await poll({});return true;});
    await probe("multiPoll",async()=>{await poll({},2);return true;});
    // Require exact field survival through the high-level generator and wire codec.
    // These conservative probes deliberately do not guess alternate wire representations.
    const end=new Date(now()+3600000);
    await probe("pollExpiry",async()=>{
        const p=await poll({endDate:end});
        return Object.hasOwn(p,"endDate")&&[end.getTime(),Math.floor(end.getTime()/1000)].includes(Number(p.endDate));
    });
    await probe("pollVoterPrivacy",async()=>{
        const p=await poll({hideVoter:true});
        const q=await poll({hideVoter:false});
        return Object.hasOwn(p,"hideVoter")&&p.hideVoter===true&&Object.hasOwn(q,"hideVoter")&&q.hideVoter===false;
    });
    await probe("pollAddOption",async()=>{
        const p=await poll({canAddOption:true});
        const q=await poll({canAddOption:false});
        return Object.hasOwn(p,"canAddOption")&&p.canAddOption===true&&Object.hasOwn(q,"canAddOption")&&q.canAddOption===false;
    });
    await probe("nativeTable",async()=>{buildNative(table("Probe",["Field","Value"],[["A","B"]]),lib.proto);return true;});
    await probe("quickReplySchema",async()=>{
        const params=JSON.stringify({display_text:"Alpha",id:"probe_alpha"});
        const decoded=roundTrip(lib,{interactiveMessage:{body:{text:QUESTION},nativeFlowMessage:{buttons:[{name:"quick_reply",buttonParamsJson:params}]}}});
        const m=decoded.interactiveMessage,b=m?.nativeFlowMessage?.buttons;
        return m?.body?.text===QUESTION&&b?.length===1&&b[0].name==="quick_reply"&&b[0].buttonParamsJson===params;
    });
    await probe("listSchema",async()=>{
        const decoded=roundTrip(lib,{listMessage:{title:QUESTION,description:"Choose",buttonText:"Open",listType:1,sections:[{title:"Options",rows:[{title:"Alpha",rowId:"probe_alpha"}]}]}});
        const m=decoded.listMessage,row=m?.sections?.[0]?.rows?.[0];
        return m?.title===QUESTION&&m.buttonText==="Open"&&m.listType===1&&row?.title==="Alpha"&&row.rowId==="probe_alpha";
    });
    return Object.freeze(result);
}
function createCapabilityReader({probe=probeCapabilities,getRegistry=()=>require("./gitplogPublicPoll").registry,env=process.env}={}){
    let active=false;
    return async ctx=>{
        if(!allowed(ctx)||ctx.sender!==ctx.chat)throw Error("forbidden");
        if(active)throw Error("busy");
        active=true;
        try{
            const registry=getRegistry();
            // A bound candidate must never silently fall back to official Baileys.
            const provider=require("./gitplogPollRouting").providerFor(ctx,{registry,env});
            if(provider==="unbound")throw Error("gitplog_capabilities_unavailable");
            return provider==="gitplog"?await registry.capabilitiesFor(ctx):await probe();
        }finally{active=false;}
    };
}
function formatCapabilities(r){
    const items=[["basicPoll","Enquete simples"],["multiPoll","Seleção múltipla"],["pollExpiry","Expiração da enquete"],["pollVoterPrivacy","Privacidade dos votos"],["pollAddOption","Adicionar opções"],["nativeTable","Tabela nativa (codec)"],["quickReplySchema","Botão interativo (codec)"],["listSchema","Lista (codec)"]];
    if(Object.hasOwn(r,"pollCombined"))items.push(["pollCombined","Configurações combinadas"]);
    const restrictions=[];
    if(r.miniApp==="blocked_external_trust")restrictions.push("MiniApp: não aprovado (dependência externa)");
    if(r.richHtml==="not_approved")restrictions.push("Rich HTML: não aprovado");
    return ["Capacidades locais de mensagens",...items.map(([k,label])=>label+": "+(r[k]==="encoded"?"codificação verificada":"não verificada")),...restrictions,"Nenhuma mensagem de teste enviada. Codificação local não comprova aceitação ou renderização pelo WhatsApp."].join("\n");
}
const readCapabilities=createCapabilityReader();
module.exports={probeCapabilities,createCapabilityReader,readCapabilities,formatCapabilities};
