"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createReceiveDiagnostics}=require("../src/utils/aiReceiveDiagnostics");
test("SDK receive logger emits fixed allowlisted labels only, ignoring raw strings and objects",()=>{
    const labels=[];let t=0;
    const d=createReceiveDiagnostics({write:x=>labels.push(x),now:()=>t});
    d.sdk([{secret:"fixture-secret",jid:"10000000000@s.whatsapp.net"},"error in handling message"]);
    d.sdk(["arbitrary fixture-secret"]);
    d.sdk(["error in handling message"]);
    d.sdk(["[handleMessage] Attempting retry request for failed decryption"]);
    assert.deepEqual(labels,["sdk_handle_message_error","sdk_decrypt_retry"]);
    t=60001;d.sdk(["error in handling message"]);
    assert.equal(labels.length,3);
});
test("receive counters distinguish notify, append and missing payload without exposing identities or contents",()=>{
    const labels=[],d=createReceiveDiagnostics({write:x=>labels.push(x)});
    d.upsert({type:"notify",messages:[{key:{remoteJid:"10000000000@s.whatsapp.net",fromMe:false},message:{conversation:"fixture text"}},{key:{remoteJid:"10000000001@lid",fromMe:false}},{key:{remoteJid:"10000000002@g.us",fromMe:false},message:{conversation:"group text"}}]});
    d.upsert({type:"append",messages:[{key:{remoteJid:"10000000001@lid",fromMe:false},message:{imageMessage:{}}}]});
    assert.deepEqual(labels,["upsert_notify","private_notify_text","private_notify_no_payload","upsert_append","private_append_other_payload"]);
});
test("actual pino child logger never writes raw SDK arguments to stream",()=>{
    const logs=[],raw=[],d=createReceiveDiagnostics({write:x=>logs.push(x)});
    const pino=require("pino")({level:"debug",hooks:{logMethod(args){d.sdk(args);}}},{write:x=>raw.push(x)});
    const child=pino.child({privateKey:"fixture"});
    child.error({message:"private fixture"},"error in handling message");
    child.warn({secret:"fixture"},"unknown message");
    assert.deepEqual(logs,["sdk_handle_message_error"]);
    assert.deepEqual(raw,[]);
});
