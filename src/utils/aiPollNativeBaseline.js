"use strict";
// Native control experiment. Never install or modify the experimental codec.
const {randomInt}=require("node:crypto");
const {allowed}=require("./aiDeveloperInspector");
const {readConfig}=require("./aiPollCanary");
const FLAG="BOT_DEV_POLL_NATIVE_BASELINE";
const controllers=new WeakMap();
function nativeConfig(env,id){
    if(env[FLAG]!=="true"||env.BOT_DEV_POLL_ACCEPTANCE==="true")return null;
    const scope=readConfig({...env,BOT_DEV_POLL_ACCEPTANCE:"true"},id);
    if(!scope)return null;
    const transport=env.BOT_DEV_POLL_BASELINE_TRANSPORT??"native";
    if(!["native","relay"].includes(transport))throw Error("invalid_baseline_transport");
    return Object.freeze({...scope,transport});
}
function recognizesNative(ctx){
    if(typeof ctx?.text!=="string"||typeof ctx.prefix!=="string"||!ctx.prefix)return false;
    const text=ctx.text.trim();
    const base=ctx.prefix+"pollbase";
    return text===base||text.startsWith(base+" ")||text.startsWith(base+"\n");
}
function createNativeBaseline({config,baileys,enabled=()=>false,now=Date.now,makeCode=()=>String(randomInt(10000000,100000000)),timeoutMs=15000,report=()=>{}}){
    if(!config||typeof enabled!=="function"||!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>30000)throw Error("invalid_native_config");
    const transport=config.transport??"native";
    if(!["native","relay"].includes(transport))throw Error("invalid_baseline_transport");
    const label=transport==="relay"?"Controle relay":"Controle nativo";
    if(transport==="relay"&&(typeof baileys.generateWAMessageContent!=="function"||typeof baileys.generateWAMessageFromContent!=="function"))throw Error("relay_generator_unavailable");
    const statusEnum=baileys.proto?.WebMessageInfo?.Status;
    if(!statusEnum||!["ERROR","SERVER_ACK","DELIVERY_ACK","READ","PLAYED"].every(k=>Number.isInteger(statusEnum[k])))throw Error("native_status_enum_unavailable");
    let socket=null,open=false,pending=null,attempted=false,busy=false,key=null,phase="not_sent",expires=0;
    const early=new Map();
    const normalize=id=>baileys.jidNormalizedUser(id||"");
    const validKey=k=>k?.remoteJid===config.chat&&k.fromMe===true&&typeof k.id==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(k.id);
    const rank={not_sent:0,submitting:0,unknown:0,submitted:1,server_ack:2,delivery_ack:3,read:4,error:0};
    function setPhase(value){if(phase===value)return;phase=value;report(value);}
    function observe(k,value){
        if(!attempted||now()>=expires||!validKey(k))return;
        if(key){
            if(k.id!==key.id)return;
            if(value==="error"){if(rank[phase]<3)setPhase("error");}
            else if(rank[value]>rank[phase])setPhase(value);
        }else if(busy&&early.size<32){
            const previous=early.get(k.id);
            if(!previous||rank[value]>rank[previous])early.set(k.id,value);
        }
    }
    function updates(list){
        if(!Array.isArray(list))return;
        for(const u of list){
            const st=u?.update?.status;
            const value=st===statusEnum.ERROR?"error":st===statusEnum.SERVER_ACK?"server_ack":st===statusEnum.DELIVERY_ACK?"delivery_ack":st===statusEnum.READ||st===statusEnum.PLAYED?"read":null;
            if(value)observe(u.key,value);
        }
    }
    function receipts(list){
        if(!Array.isArray(list))return;
        for(const u of list){
            if(u?.receipt?.userJid!==config.chat)continue;
            if(u.receipt.readTimestamp)observe(u.key,"read");
            else if(u.receipt.receiptTimestamp)observe(u.key,"delivery_ack");
        }
    }
    function bind(sock){
        socket=sock;open=false;pending=null;
        return Object.freeze({
            open(){if(socket===sock&&normalize(sock.user?.id)===config.account)open=true;},
            close(){if(socket===sock){open=false;pending=null;socket=null;}},
            updates(list){if(socket===sock&&open)updates(list);},
            receipts(list){if(socket===sock&&open)receipts(list);}
        });
    }
    function authorized(ctx){
        return enabled()===true&&allowed(ctx)&&ctx.sessionId===config.sessionId&&ctx.chat===config.chat&&ctx.sender===config.chat&&ctx.sock===socket&&open&&normalize(socket?.user?.id)===config.account;
    }
    function status(){
        const descriptions={not_sent:"nenhuma tentativa",submitting:"envio em andamento",unknown:"resultado incerto; não repetir",submitted:"submetido localmente; sem ACK",server_ack:"ACK do servidor; entrega não comprovada",delivery_ack:"ACK de entrega observado; confira a interface",read:"ACK de leitura observado; confira a interface",error:"erro de mensagem observado; não repetir"};
        return label+": "+descriptions[phase]+". Tentativas: "+Number(attempted)+"/1."+(attempted&&now()>=expires?" Janela de observação encerrada.":"");
    }
    async function handle(ctx){
        if(!recognizesNative(ctx)||!authorized(ctx))return null;
        const text=ctx.text.trim(),base=ctx.prefix+"pollbase";
        if(text===base||text===base+" status")return status();
        if(text===base+" send"){
            if(attempted)return status();
            if(pending&&now()<pending.expires)return "Já existe confirmação pendente: "+base+" confirm "+pending.code;
            const code=makeCode();
            if(!/^[0-9]{8}$/.test(code))return "Confirmação indisponível.";
            pending={code,expires:now()+60000,origin:ctx.message.key.id};
            return "Prévia: "+label+", Alfa / Beta, escolha única. Para autorizar em 60s: "+base+" confirm "+code;
        }
        const match=text.match(/^(.+) confirm ([0-9]{8})$/);
        if(!match||match[1]!==base||!pending||pending.code!==match[2]||pending.origin===ctx.message.key.id||now()>=pending.expires||attempted)return "Confirmação inválida ou expirada. Use "+base+" status.";
        pending=null;attempted=true;busy=true;expires=now()+600000;setPhase("submitting");
        const selected=socket;
        let timer;
        const task=Promise.resolve().then(async()=>{
            if(!authorized(ctx)||socket!==selected){setPhase("unknown");return status();}
            const payload={poll:{name:label,values:["Alfa","Beta"],selectableCount:1}};
            if(transport==="native"){
                const sent=await selected.sendMessage(config.chat,payload);
                if(!validKey(sent?.key)){setPhase("unknown");return status();}
                key=sent.key;
            }else{
                const native=await baileys.generateWAMessageContent(payload,{});
                const message=baileys.generateWAMessageFromContent(config.chat,native,{userJid:selected.user.id});
                if(!validKey(message?.key)||!message.message||!authorized(ctx)||socket!==selected||phase==="unknown"){setPhase("unknown");return status();}
                // Correlate before relay, including ACKs that arrive while it is in flight.
                key=message.key;
                const observed=await selected.relayMessage(config.chat,message.message,{messageId:key.id,additionalNodes:[{tag:"meta",attrs:{polltype:"creation"}}]});
                if(observed!==key.id){if(rank[phase]<2)setPhase("unknown");return status();}
            }
            if(phase!=="unknown"&&phase!=="error"&&rank[phase]<1)setPhase("submitted");
            const observed=early.get(key.id);early.clear();
            if(observed)observe(key,observed);
            return status();
        }).catch(()=>{if(rank[phase]<2&&phase!=="error")setPhase("unknown");return status();}).finally(()=>{busy=false;early.clear();});
        const deadline=new Promise(resolve=>{timer=setTimeout(()=>{if(rank[phase]<2&&phase!=="error")setPhase("unknown");resolve(status());},timeoutMs);});
        try{return await Promise.race([task,deadline]);}finally{clearTimeout(timer);}
    }
    return Object.freeze({bind,handle,recognizes:recognizesNative});
}
let singleton;
function configureNative({env=process.env,id,state,baileys,report=()=>{}}){
    const config=nativeConfig(env,id);
    if(!config)return null;
    if(state?.creds?.registered!==true||baileys.jidNormalizedUser(state.creds.me?.id||"")!==config.account)throw Error("native_sender_mismatch");
    const fingerprint=JSON.stringify(config);
    if(singleton&&singleton.fingerprint!==fingerprint)throw Error("native_config_changed");
    if(!singleton)singleton={fingerprint,controller:createNativeBaseline({config,baileys,report,enabled:()=>{try{return JSON.stringify(nativeConfig(env,id))===fingerprint;}catch{return false;}}})};
    return Object.freeze({bind(sock){controllers.set(sock,singleton.controller);return singleton.controller.bind(sock);}});
}
function getNative(sock){return controllers.get(sock);}
module.exports={nativeConfig,createNativeBaseline,configureNative,getNative,recognizesNative};
