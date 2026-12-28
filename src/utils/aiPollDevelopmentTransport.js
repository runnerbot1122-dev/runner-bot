"use strict";
// Development acceptance adapter. Not installed by the bot startup or live router.
// Only a trusted caller may provide the isolated socket and approved test chat.
const {allowed}=require("./aiDeveloperInspector");
const {generateVerifiedPoll}=require("./aiPollVerifiedMessage");
const {prepareOfflineCandidatePoll}=require("./aiPollCodecCandidate");
const {validateAdvancedPoll}=require("./aiAdvancedPolls");
function createDevelopmentPollTransport({offline=false,baileys,socket,chat,store,sessionId,now=Date.now}={}){
    if(offline!==true)throw Error("offline_only");
    if(!/^[0-9]{5,20}@s\.whatsapp\.net$/.test(chat||"")||typeof socket?.relayMessage!=="function"||
        typeof socket?.user?.id!=="string"||typeof baileys?.generateWAMessageFromContent!=="function")throw Error("transport_unavailable");
    if(store&&(typeof store.save!=="function"||typeof store.getMessage!=="function"||typeof sessionId!=="string"||!sessionId))throw Error("invalid_store");
    function auth(ctx){
        if(!allowed(ctx)||ctx.sender!==chat||ctx.chat!==chat||ctx.sock!==socket||(store&&ctx.sessionId!==sessionId))throw Error("forbidden");
    }
    async function verifyPoll(args){
        await prepareOfflineCandidatePoll(args,{baileys,now});
        return {supported:true,unsupported:[],delivery:"offline_only"};
    }
    async function preparePollDelivery(ctx,args){
        auth(ctx);
        const p=validateAdvancedPoll(args,{now});
        const r=await prepareOfflineCandidatePoll(p,{baileys,now});
        auth(ctx);
        const m=generateVerifiedPoll(baileys,chat,r,socket.user.id);
        if(m?.key?.remoteJid!==chat||m.key.fromMe!==true||typeof m.key.id!=="string"||!m.key.id)throw Error("invalid_message");
        const codec=baileys.proto.Message;
        const verify=()=>{
            if(!Buffer.from(codec.encode(m.message).finish()).equals(r.bytes))throw Error("message_changed");
        };
        verify();
        const id=m.key.id;
        let used=false;
        return async()=>{
            if(used)throw Error("already_used");
            used=true;
            auth(ctx);
            validateAdvancedPoll(p,{now});
            verify();
            if(store&&["endDate","hideVoter","canAddOption"].some(k=>Object.hasOwn(p,k)))store.save(m.key,sessionId,r.bytes);
            const observed=await socket.relayMessage(chat,m.message,{messageId:id});
            return observed===id?{key:{remoteJid:chat,id,fromMe:true}}:null;
        };
    }
    return Object.freeze({verifyPoll,preparePollDelivery});
}
module.exports={createDevelopmentPollTransport};
