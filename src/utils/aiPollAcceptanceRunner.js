"use strict";
// Standalone acceptance runner; never imported by the production connection.
const {installCandidateCodec,prepareOfflineCandidatePoll}=require("./aiPollCodecCandidate");
const {generateVerifiedPoll}=require("./aiPollVerifiedMessage");
const {createDevelopmentPollStore}=require("./aiPollDevelopmentStore");
const PHONE=/^[1-9]\d{7,14}$/;
function acceptanceConfig(account,recipient){
    if(typeof account!=="string"||typeof recipient!=="string"||!PHONE.test(account)||!PHONE.test(recipient)||account===recipient)throw Error("invalid_test_accounts");
    return Object.freeze({account:account+"@s.whatsapp.net",chat:recipient+"@s.whatsapp.net"});
}
const cases=Object.freeze([
    Object.freeze({name:"Teste A - escolha única",values:Object.freeze(["Alfa","Beta"]),selectableCount:1,hideVoter:false,canAddOption:true}),
    Object.freeze({name:"Teste B - múltiplas escolhas",values:Object.freeze(["Alfa","Beta","Gama"]),selectableCount:2,hideVoter:true,canAddOption:false})
]);
async function boundedSubmit(submit,ms){
    let timer;
    try{return await Promise.race([Promise.resolve().then(submit),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("submission_unconfirmed")),ms);})]);}
    finally{clearTimeout(timer);}
}
async function runAcceptance({baileys,account,recipient,connect,ask,report,now=Date.now,sendTimeoutMs=15000}={}){
    const config=acceptanceConfig(account,recipient);
    if(typeof connect!=="function"||typeof ask!=="function"||typeof report!=="function"||!Number.isInteger(sendTimeoutMs)||sendTimeoutMs<50||sendTimeoutMs>30000)throw Error("invalid_runner");
    if(await ask("Confirme que AMBAS as contas são exclusivamente de teste e autorizadas. Digite ACEITO TESTE ISOLADO: ")!=="ACEITO TESTE ISOLADO")return {status:"cancelled",submitted:0};
    const restore=installCandidateCodec(baileys,{isolatedAcceptance:true});
    let connection,store,submitted=0;
    try{
        const sessionId="isolated-poll-acceptance";
        store=createDevelopmentPollStore({offline:true,baileys,sessionId,chat:config.chat,now,maxEntries:2,ttlMs:600000});
        connection=await connect({getMessage:key=>store.getMessage(key,sessionId)});
        const socket=connection?.socket;
        const assertConnected=()=>{
            if(connection?.isOpen()!==true||baileys.jidNormalizedUser(socket?.user?.id||"")!==config.account)throw Error("test_account_mismatch_or_disconnected");
        };
        assertConnected();
        for(let i=0;i<cases.length;i++){
            const p={...cases[i],values:[...cases[i].values],endDate:new Date(now()+300000).toISOString()};
            report({kind:"preview",case:i+1,chat:config.chat,poll:structuredClone(p),privacy:"unverified_use_only_synthetic_votes"});
            if(await ask("Para enviar APENAS esta enquete, digite ENVIAR TESTE "+(i+1)+": ")!=="ENVIAR TESTE "+(i+1))break;
            assertConnected();
            const r=await prepareOfflineCandidatePoll(p,{baileys,now});
            const m=generateVerifiedPoll(baileys,config.chat,r,socket.user.id);
            if(m?.key?.remoteJid!==config.chat||m.key.fromMe!==true||typeof m.key.id!=="string"||!m.key.id||
               !Buffer.from(baileys.proto.Message.encode(m.message).finish()).equals(r.bytes))throw Error("message_changed");
            assertConnected();
            store.save(m.key,sessionId,r.bytes);
            const observed=await boundedSubmit(()=>{assertConnected();return socket.relayMessage(config.chat,m.message,{messageId:m.key.id});},sendTimeoutMs);
            if(observed!==m.key.id)throw Error("submission_unconfirmed");
            submitted++;
            report({kind:"submitted",case:i+1,id:m.key.id,delivery:"not_verified"});
        }
        if(submitted)await ask("Confira no aparelho receptor a seleção, adição de opções, visibilidade e expiração. Use somente votos fictícios. Digite ENCERRAR ao terminar: ",600000);
        return {status:submitted?"submitted_unverified":"cancelled",submitted};
    }finally{
        // Close first; the codec must remain installed during pending socket teardown.
        try{if(connection)await connection.close();}finally{if(store)store.clear();restore();}
    }
}
module.exports={acceptanceConfig,runAcceptance};
