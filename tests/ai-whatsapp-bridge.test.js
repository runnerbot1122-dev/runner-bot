"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createBridge,validate}=require("../src/utils/aiWhatsAppBridge");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,sessionId:"test",isOwner:true,isGroup:false,message:{key:{id:"a",remoteJid:chat,fromMe:false}}};
const message={operation:"send_text",arguments:{text:"Olá!"}};
const poll={operation:"create_poll",arguments:{name:"Preferência",values:["Estável","Beta"],selectableCount:1}};
function confirm(p,sock,changes={}){return {...ctx,message:{key:{...ctx.message.key,id:"b"}},text:"confirmar envio "+p.id,sock,...changes};}
test("disabled by default and rejects unauthorized context and arbitrary destinations",()=>{
    assert.throws(()=>createBridge().propose(ctx,message),/bridge_disabled/);
    const b=createBridge({enabled:true});
    assert.throws(()=>b.propose({...ctx,isOwner:false},message),/forbidden/);
    assert.throws(()=>b.propose({...ctx,isGroup:true},message),/forbidden/);
    assert.throws(()=>b.propose(ctx,{...message,arguments:{text:"hi",jid:"456@s.whatsapp.net"}}),/invalid_arguments/);
    assert.throws(()=>validate({operation:"raw_socket",arguments:{}}),/unsupported_operation/);
});
test("validates poll parameters and text boundaries",()=>{
    assert.deepEqual(validate(poll).content,{poll:poll.arguments});
    for(const values of [["A","a"],["a"],["a","\u202eb"]])assert.throws(()=>validate({...poll,arguments:{...poll.arguments,values}}));
    assert.throws(()=>validate({...poll,arguments:{...poll.arguments,selectableCount:2}}),/invalid_arguments/);
    assert.throws(()=>validate({operation:"send_text",arguments:{text:"x".repeat(1501)}}),/invalid_content/);
});
test("confirmation submits exactly the preview to the current private chat once",async()=>{
    const b=createBridge({enabled:true}),calls=[];
    const sock={sendMessage:async(...args)=>{calls.push(args);return {key:{id:"sent",remoteJid:chat}};}};
    const p=b.propose(ctx,poll);
    p.preview.poll.values[0]="modified";
    assert.equal(calls.length,0);
    await assert.rejects(b.confirm(confirm(p,sock,{sessionId:"other"}),p.id),/invalid_confirmation/);
    await assert.rejects(b.confirm(confirm(p,sock,{message:ctx.message}),p.id),/invalid_confirmation/);
    assert.deepEqual(await b.confirm(confirm(p,sock),p.id),{operation:"create_poll",status:"submitted"});
    assert.deepEqual(calls,[[chat,{poll:poll.arguments}]]);
    await assert.rejects(b.confirm(confirm(p,sock),p.id),/invalid_confirmation/);
    assert.throws(()=>b.propose(ctx,message),/busy/);
});
test("expiration, cancellation and ambiguous delivery never cause retries",async()=>{
    let t=0;const b=createBridge({enabled:true,now:()=>t});
    let p=b.propose(ctx,message);t=60000;
    await assert.rejects(b.confirm(confirm(p,{}),p.id),/invalid_confirmation/);
    p=b.propose(ctx,message);assert.equal(b.cancel(ctx,p.id),true);
    await assert.rejects(b.confirm(confirm(p,{}),p.id),/invalid_confirmation/);
    p=b.propose(ctx,message);let calls=0;
    const sock={sendMessage:async()=>{calls++;throw Error("network uncertain");}};
    assert.equal((await b.confirm(confirm(p,sock),p.id)).status,"unconfirmed");
    await assert.rejects(b.confirm(confirm(p,sock),p.id),/invalid_confirmation/);
    assert.equal(calls,1);
});
