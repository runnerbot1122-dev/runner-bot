"use strict";
// Explicitly opt-in, three independent fixed synthetic trials for the existing bot account.
// Do not enable on a shared multi-session deployment: codec is process-wide.
const {randomBytes}=require("node:crypto");
const {acceptanceConfig}=require("./aiPollAcceptanceRunner");
const {installCandidateCodec,prepareOfflineCandidatePoll}=require("./aiPollCodecCandidate");
const {generateVerifiedPoll}=require("./aiPollVerifiedMessage");
const {createDevelopmentPollStore}=require("./aiPollDevelopmentStore");
const {allowed}=require("./aiDeveloperInspector");
const {allowedOwnerChat}=require("./aiOwnerChatAccess");
const {validateAdvancedPoll}=require("./aiAdvancedPolls");
const cases=Object.freeze({
    a:Object.freeze({name:"Teste A - expiração",values:Object.freeze(["Alfa","Beta"]),selectableCount:1}),
    b:Object.freeze({name:"Teste B - privacidade experimental",values:Object.freeze(["Alfa","Beta"]),selectableCount:1,hideVoter:true}),
    c:Object.freeze({name:"Teste C - adicionar opções",values:Object.freeze(["Alfa","Beta"]),selectableCount:1,canAddOption:true})
});
const FLAG="BOT_DEV_POLL_ACCEPTANCE";
function readConfig(env,id){
    if(env[FLAG]!=="true"||env.BOT_DEV_POLL_TEST_SESSION!==id)return null;
    if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(id)||env.BOT_DEV_POLL_SINGLE_SESSION_ACK!=="true")throw Error("invalid_canary_config");
    const accounts=acceptanceConfig(env.BOT_DEV_POLL_TEST_SENDER,env.BOT_DEV_POLL_TEST_RECIPIENT);
    const lid=env.BOT_DEV_POLL_TEST_RECIPIENT_LID;
    if(lid!==undefined&&(!/^[0-9]{5,20}@lid$/.test(lid)||typeof lid!=="string"))throw Error("invalid_canary_config");
    return Object.freeze({...accounts,phoneChat:accounts.chat,chat:lid??accounts.chat,sessionId:id});
}
function createCanary({baileys,config,enabled=()=>false,now=Date.now,timeoutMs=15000,direct=false,groupDelivery=false}){
    if(!config||typeof enabled!=="function"||!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>30000)throw Error("invalid_canary_config");
    const store=createDevelopmentPollStore({offline:true,baileys,chat:config.chat,allowLid:config.chat.endsWith("@lid"),sessionId:config.sessionId,now,maxEntries:3,ttlMs:600000});
    // Separate bounded memory for owner-console polls; no session or credential persistence.
    const consoleStore=createDevelopmentPollStore({offline:true,baileys,chat:config.chat,allowLid:config.chat.endsWith("@lid"),sessionId:config.sessionId,now,maxEntries:64,ttlMs:7*86400000});
    const groupStores=new Map();
    function groupStore(chat){
        for(const [jid,s] of groupStores)if(s.size()===0)groupStores.delete(jid);
        let s=groupStores.get(chat);
        if(!s){
            if(groupStores.size>=8)throw Error("group_store_full");
            s=createDevelopmentPollStore({offline:true,baileys,chat,allowGroup:true,sessionId:config.sessionId,now,maxEntries:16,ttlMs:7*86400000});
            groupStores.set(chat,s);
        }
        return s;
    }
    let socket=null,open=false,disabled=false,pending=null,active=false,windowEnd=0,generation=0;
    const attempted=new Set();
    const normalize=id=>baileys.jidNormalizedUser(id||"");
    function bind(sock){
        socket=sock;open=false;pending=null;generation++;
        return Object.freeze({
            open(){if(socket===sock&&normalize(sock.user?.id)===config.account)open=true;},
            close(){if(socket===sock){open=false;pending=null;socket=null;generation++;}}
        });
    }
    function authorized(ctx){
        return enabled()===true&&allowed(ctx)&&ctx.sessionId===config.sessionId&&ctx.chat===config.chat&&ctx.sender===config.chat&&ctx.sock===socket&&open&&normalize(socket?.user?.id)===config.account;
    }
    async function getMessage(key){return await store.getMessage(key,config.sessionId)||await consoleStore.getMessage(key,config.sessionId)||await groupStores.get(key?.remoteJid)?.getMessage(key,config.sessionId);}
    function consoleAuthorized(ctx){
        const group=groupDelivery===true&&enabled()===true&&ctx?.isGroup===true&&allowedOwnerChat(ctx)&&ctx.sender===ctx.message.key.participant&&ctx.sessionId===config.sessionId&&ctx.sock===socket&&open&&normalize(socket?.user?.id)===config.account;
        return (authorized(ctx)||group)&&!disabled&&!active;
    }
    async function verifyConsolePoll(ctx,args){
        if(!consoleAuthorized(ctx))return {supported:false};
        const p=validateAdvancedPoll(args,{now});
        if(!["endDate","hideVoter","canAddOption"].some(k=>Object.hasOwn(p,k)))return {supported:false};
        const mark=generation;
        await prepareOfflineCandidatePoll(p,{baileys,now});
        return {supported:consoleAuthorized(ctx)&&generation===mark};
    }
    async function prepareConsoleDelivery(ctx,args){
        if(!consoleAuthorized(ctx))throw Error("forbidden");
        const p=validateAdvancedPoll(args,{now}),mark=generation,bound=socket,chat=ctx.chat,deadline=now()+15000;
        if(!["endDate","hideVoter","canAddOption"].some(k=>Object.hasOwn(p,k)))throw Error("not_advanced_poll");
        const prepared=await prepareOfflineCandidatePoll(p,{baileys,now});
        if(!consoleAuthorized(ctx)||generation!==mark||socket!==bound||now()>=deadline)throw Error("delivery_expired");
        const m=generateVerifiedPoll(baileys,chat,prepared,bound.user.id);
        if(m.key?.remoteJid!==chat||m.key.fromMe!==true||!Buffer.from(baileys.proto.Message.encode(m.message).finish()).equals(prepared.bytes))throw Error("message_changed");
        let used=false;
        return async()=>{
            if(used||!consoleAuthorized(ctx)||ctx.chat!==chat||generation!==mark||socket!==bound||now()>=deadline)throw Error("delivery_expired");
            used=true;
            validateAdvancedPoll(p,{now});
            active=true;
            try{
                const targetStore=ctx.isGroup?groupStore(chat):consoleStore;
                targetStore.save(m.key,config.sessionId,prepared.bytes);
                const observed=await bound.relayMessage(chat,m.message,{messageId:m.key.id,additionalNodes:[{tag:"meta",attrs:{polltype:"creation"}}]});
                return observed===m.key.id?{key:{...m.key}}:undefined;
            }finally{active=false;}
        };
    }
    function recognizes(ctx){
        if(typeof ctx?.text!=="string"||typeof ctx.prefix!=="string"||!ctx.prefix)return false;
        return ctx.text===ctx.prefix+"polltest status"||ctx.text===ctx.prefix+"polltest off"||
            ctx.text===ctx.prefix+"polltest a"||ctx.text===ctx.prefix+"polltest b"||ctx.text===ctx.prefix+"polltest c"||/^confirmar polltest [a-f0-9]{32}$/.test(ctx.text);
    }
    async function handle(ctx){
        if(!recognizes(ctx)||!authorized(ctx))return null;
        const text=ctx.text,base=ctx.prefix+"polltest ";
        if(text===base+"off"){disabled=true;pending=null;return "Modo de teste desativado. Nenhum novo teste será enviado. Reinicie com BOT_DEV_POLL_ACCEPTANCE=false para remover o codec experimental.";}
        if(text===base+"status")return "Teste restrito: "+(disabled?"desativado":active?"envio em andamento":windowEnd&&now()>=windowEnd?"janela encerrada":"disponível")+". Tentativas: "+attempted.size+"/3. Entrega real ainda não validada.";
        if(disabled||active)return "Teste indisponível.";
        if(windowEnd&&now()>=windowEnd){pending=null;return "Janela de teste encerrada.";}
        let plan;
        if(text===base+"a"||text===base+"b"||text===base+"c"){
            const which=text.slice(-1);
            if(attempted.has(which))return "Este caso já foi tentado. Não será repetido automaticamente.";
            if(pending&&now()<pending.expiresAt)return "Já existe uma confirmação pendente.";
            if(!windowEnd)windowEnd=now()+15*60000;
            const p={...cases[which],values:[...cases[which].values],...(which==="a"?{endDate:new Date(now()+300000).toISOString()}:{})};
            if(direct===true){
                plan={which,p,expiresAt:now()+60000};
            }else{
                const id=randomBytes(16).toString("hex");
                pending={which,id,p,origin:ctx.message.key.id,expiresAt:now()+60000};
                return "Prévia fictícia (privacidade não validada):\n"+JSON.stringify(p,null,2)+"\nConfirme em até 60s: confirmar polltest "+id;
            }
        }else{
            plan=pending;
            if(!plan||text!=="confirmar polltest "+plan.id||plan.origin===ctx.message.key.id||now()>=plan.expiresAt)return "Confirmação inválida ou expirada.";
        }
        pending=null;attempted.add(plan.which);active=true;
        let timer,started=false;
        const task=Promise.resolve().then(async()=>{
            const prepared=await prepareOfflineCandidatePoll(plan.p,{baileys,now});
            if(!authorized(ctx)||disabled||now()>=plan.expiresAt||now()>=windowEnd)return "Teste cancelado antes do envio.";
            const m=generateVerifiedPoll(baileys,config.chat,prepared,socket.user.id);
            if(m.key?.remoteJid!==config.chat||m.key.fromMe!==true||!Buffer.from(baileys.proto.Message.encode(m.message).finish()).equals(prepared.bytes))throw Error("message_changed");
            store.save(m.key,config.sessionId,prepared.bytes);
            if(!authorized(ctx)||disabled||now()>=plan.expiresAt)return "Teste cancelado antes do envio.";
            started=true;
            const observed=await socket.relayMessage(config.chat,m.message,{messageId:m.key.id,additionalNodes:[{tag:"meta",attrs:{polltype:"creation"}}]});
            return observed===m.key.id?"Envio submetido. Confira a enquete no WhatsApp; use apenas votos fictícios. ID: "+m.key.id:"Envio não confirmado; não repita.";
        }).catch(()=>started?"Envio não confirmado; não repita.":"Teste bloqueado antes do envio.").finally(()=>{active=false;});
        const deadline=new Promise(resolve=>{timer=setTimeout(()=>{disabled=true;pending=null;resolve(started?"Envio não confirmado; modo bloqueado.":"Tempo limite; modo bloqueado.");},timeoutMs);});
        try{return await Promise.race([task,deadline]);}finally{clearTimeout(timer);}
    }
    return Object.freeze({bind,getMessage,recognizes,handle,verifyConsolePoll,prepareConsoleDelivery});
}
let singleton;
const bindings=new WeakMap();
function configureConnection({env=process.env,id,state,baileys}){
    const config=readConfig(env,id);
    if(!config)return null;
    if(state?.creds?.registered!==true||baileys.jidNormalizedUser(state.creds.me?.id||"")!==config.account)throw Error("canary_requires_existing_test_sender");
    const fingerprint=JSON.stringify(config);
    if(singleton&&singleton.fingerprint!==fingerprint)throw Error("canary_config_changed_restart_required");
    if(!singleton){
        const restore=installCandidateCodec(baileys,{isolatedAcceptance:true});
        try{
            const controller=createCanary({baileys,config,direct:true,groupDelivery:env.BOT_DEV_GROUP_RUNTIME==="true",enabled:()=>{try{return JSON.stringify(readConfig(env,id))===fingerprint;}catch{return false;}}});
            singleton={fingerprint,controller};
        }catch(e){restore();throw e;}
    }
    return Object.freeze({
        getMessage:singleton.controller.getMessage,
        bind(sock){bindings.set(sock,singleton.controller);return singleton.controller.bind(sock);}
    });
}
function getCanary(sock){return bindings.get(sock);}
module.exports={readConfig,createCanary,configureConnection,getCanary};
