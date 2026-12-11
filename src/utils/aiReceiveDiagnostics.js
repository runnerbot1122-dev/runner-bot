"use strict";
// Only fixed diagnostic labels. Never emit SDK arguments or message contents.
const SDK_EVENTS=new Map([
    ["error in handling message","sdk_handle_message_error"],
    ["error in handling msmsg","sdk_handle_msmsg_error"],
    ["[handleMessage] Attempting retry request for failed decryption","sdk_decrypt_retry"],
    ["failed to request placeholder resend for unavailable message","sdk_placeholder_error"],
    ["requested placeholder resend for unavailable message","sdk_placeholder_requested"],
    ["failed to ack message after error","sdk_ack_error"],
    ["status session unsupported by configured repository","sdk_status_unsupported"]
]);
function createReceiveDiagnostics({write=label=>console.log("[RX-DIAG]",label),now=Date.now}={}){
    let start=now(),count=0;
    const seen=new Set();
    function report(label){
        const time=now();
        if(time-start>=60000){start=time;count=0;seen.clear();}
        if(count>=24||seen.has(label))return;
        count++;seen.add(label);write(label);
    }
    function sdk(args){
        if(!Array.isArray(args))return;
        for(const arg of args){
            if(typeof arg==="string"&&SDK_EVENTS.has(arg)){report(SDK_EVENTS.get(arg));break;}
        }
    }
    function upsert(update){
        const type=update?.type==="notify"?"notify":update?.type==="append"?"append":"other";
        report("upsert_"+type);
        for(const m of Array.isArray(update?.messages)?update.messages.slice(0,100):[]){
            if(m?.key?.fromMe===true)continue;
            if(m?.key?.remoteJid?.endsWith("@g.us"))continue;
            if(!/^\d+@(s\.whatsapp\.net|lid)$/.test(m?.key?.remoteJid||""))continue;
            report("private_"+type+(m.message? (typeof m.message.conversation==="string"||typeof m.message.extendedTextMessage?.text==="string"?"_text":"_other_payload"):"_no_payload"));
        }
    }
    return {sdk,upsert};
}
module.exports={createReceiveDiagnostics};
