"use strict";
// Test fixture only: real Baileys messages-send module above synthetic lower socket.
// No actual connection, account state, session files, network or encryption keys.
const {EventEmitter}=require("node:events");
const path=require("node:path");
function createOfflineRelay(baileys,{patchMessageBeforeSending=async m=>m}={}){
    const base=path.dirname(require.resolve("@whiskeysockets/baileys"));
    const modules=["Socket/groups.js","Socket/newsletter.js","Socket/messages-send.js"].map(p=>require.resolve(path.join(base,p)));
    const cache=modules.map(p=>require.cache[p]);
    const [groups,newsletter,messages]=modules;
    const encrypted=[],stanzas=[],writes=[];
    const me="11111111111@s.whatsapp.net",recipient="22222222222@s.whatsapp.net";
    const group="33333333333-4444444444@g.us";
    const noNetwork=async()=>{throw Error("offline_fixture_network_forbidden");};
    const logger={trace(){},debug(){},info(){},warn(){},error(){},child(){return this;}};
    const fake={
        user:{id:me},ev:new EventEmitter(),
        authState:{creds:{me:{id:me}},keys:{
            async transaction(fn){return fn();},
            async get(type,keys){
                if(type==="session")return Object.fromEntries(keys.map(k=>[k,{}]));
                if(type==="sender-key-memory")return {};
                throw Error("unexpected_key_read");
            },
            async set(value){writes.push(value);}
        }},
        signalRepository:{
            jidToSignalProtocolAddress(jid){return jid;},
            async encryptMessage({jid,data}){
                encrypted.push({kind:"direct",jid,data:Buffer.from(data)});
                return {type:"msg",ciphertext:Buffer.from([1,2,3])};
            },
            async encryptGroupMessage({group,data}){
                encrypted.push({kind:"group",jid:group,data:Buffer.from(data)});
                return {ciphertext:Buffer.from([4,5,6]),senderKeyDistributionMessage:Buffer.from([7,8])};
            }
        },
        processingMutex:{mutex:fn=>fn()},
        upsertMessage:noNetwork,query:noNetwork,executeUSyncQuery:noNetwork,
        fetchPrivacySettings:noNetwork,groupToggleEphemeral:noNetwork,
        async groupMetadata(jid){
            if(jid!==group)throw Error("unexpected_group");
            return {id:group,addressingMode:"pn",participants:[{id:me},{id:recipient}]};
        },
        async sendNode(stanza){stanzas.push(stanza);}
    };
    let sock;
    try{
        require.cache[groups]={id:groups,filename:groups,loaded:true,exports:{makeGroupsSocket:()=>fake}};
        require.cache[newsletter]={id:newsletter,filename:newsletter,loaded:true,exports:{makeNewsletterSocket:s=>s}};
        delete require.cache[messages];
        const {makeMessagesSocket}=require(messages);
        sock=makeMessagesSocket({logger,options:{},customUploadHosts:[],patchMessageBeforeSending,
            userDevicesCache:{get(user){
                if(![me.split("@")[0],recipient.split("@")[0]].includes(user))throw Error("unexpected_device_lookup");
                return [{user,device:1}];
            },set(){throw Error("unexpected_cache_write");}}});
    }finally{
        modules.forEach((p,i)=>{if(cache[i])require.cache[p]=cache[i];else delete require.cache[p];});
    }
    return {sock,encrypted,stanzas,writes,me,recipient,group};
}
module.exports={createOfflineRelay};
