"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {nativeConfig,createNativeBaseline,recognizesNative}=require("../src/utils/aiPollNativeBaseline");
const account="12025550101@s.whatsapp.net",chat="12345678901234@lid";
const env={BOT_DEV_POLL_NATIVE_BASELINE:"true",BOT_DEV_POLL_ACCEPTANCE:"false",BOT_DEV_POLL_SINGLE_SESSION_ACK:"true",BOT_DEV_POLL_TEST_SESSION:"main",BOT_DEV_POLL_TEST_SENDER:"12025550101",BOT_DEV_POLL_TEST_RECIPIENT:"12025550102",BOT_DEV_POLL_TEST_RECIPIENT_LID:chat};
const Status={ERROR:0,PENDING:1,SERVER_ACK:2,DELIVERY_ACK:3,READ:4,PLAYED:5};
const baileys={jidNormalizedUser:id=>id,proto:{WebMessageInfo:{Status}}};
function fixture(options={}){
    let now=1000,seq=0,enabled=true;
    const reports=[],sends=[];
    const key={id:"native-test-message",remoteJid:chat,fromMe:true};
    const sock={user:{id:account},sendMessage:async(...args)=>{sends.push(args);return {key};}};
    const c=createNativeBaseline({config:nativeConfig(env,"main"),baileys,enabled:()=>enabled,now:()=>now,makeCode:()=>"12345678",report:x=>reports.push(x),...options});
    const b=c.bind(sock);b.open();
    const ctx=(text,override={})=>({sock,sessionId:"main",chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",text,message:{key:{remoteJid:chat,fromMe:false,id:"input-"+(++seq)}},...override});
    const handle=(text,override)=>c.handle(ctx(text,override));
    return {c,b,sock,key,handle,ctx,reports,sends,advance:n=>{now+=n;},disable:()=>{enabled=false;}};
}
test("native flag is mutually exclusive with experimental codec",()=>{
    assert.equal(nativeConfig({...env,BOT_DEV_POLL_ACCEPTANCE:"true"},"main"),null);
    assert.equal(nativeConfig({...env,BOT_DEV_POLL_NATIVE_BASELINE:"false"},"main"),null);
    assert.equal(nativeConfig(env,"other"),null);
    assert.equal(nativeConfig(env,"main").chat,chat);
});
test("native control submits exactly one ordinary poll after confirmation",async()=>{
    const f=fixture();
    assert.match(await f.handle("7pollbase status"),/0\/1/);
    assert.match(await f.handle("7pollbase send"),/12345678/);
    assert.equal(f.sends.length,0);
    assert.match(await f.handle("7pollbase confirm 00000000"),/inválida/);
    assert.equal(f.sends.length,0);
    assert.match(await f.handle("7pollbase confirm 12345678"),/sem ACK/);
    assert.deepEqual(f.sends,[[chat,{poll:{name:"Controle nativo",values:["Alfa","Beta"],selectableCount:1}}]]);
    await f.handle("7pollbase send");await f.handle("7pollbase confirm 12345678");
    assert.equal(f.sends.length,1);
});
test("only exact matching message ACKs advance delivery status",async()=>{
    const f=fixture();await f.handle("7pollbase send");await f.handle("7pollbase confirm 12345678");
    f.b.updates([{key:{...f.key,id:"other"},update:{status:Status.READ}},{key:{...f.key,remoteJid:"987654321@lid"},update:{status:Status.READ}}]);
    assert.match(await f.handle("7pollbase status"),/sem ACK/);
    f.b.updates([{key:f.key,update:{status:Status.SERVER_ACK}}]);
    assert.match(await f.handle("7pollbase status"),/entrega não comprovada/);
    f.b.receipts([{key:f.key,receipt:{userJid:"987654321@lid",readTimestamp:1}}]);
    assert.match(await f.handle("7pollbase status"),/entrega não comprovada/);
    f.b.updates([{key:f.key,update:{status:Status.DELIVERY_ACK}}]);
    assert.match(await f.handle("7pollbase status"),/ACK de entrega/);
    f.b.receipts([{key:f.key,receipt:{userJid:chat,readTimestamp:1}}]);
    f.b.updates([{key:f.key,update:{status:Status.SERVER_ACK}}]);
    assert.match(await f.handle("7pollbase status"),/ACK de leitura/);
    assert.deepEqual(f.reports,["submitting","submitted","server_ack","delivery_ack","read"]);
});
test("reject unauthorized origins, expired confirmation and disabled controller",async()=>{
    const f=fixture();
    for(const override of [{isOwner:false},{isGroup:true},{sender:"987654321@lid"},{sessionId:"other"},{sock:{}}]){
        assert.equal(await f.handle("7pollbase send",override),null);
    }
    await f.handle("7pollbase send");f.advance(60001);
    assert.match(await f.handle("7pollbase confirm 12345678"),/expirada/);
    assert.equal(f.sends.length,0);
    f.disable();assert.equal(await f.handle("7pollbase send"),null);
});
test("correlates ACK arriving before sendMessage returns",async()=>{
    const f=fixture();
    f.sock.sendMessage=async()=>{f.b.updates([{key:f.key,update:{status:Status.DELIVERY_ACK}}]);return {key:f.key};};
    await f.handle("7pollbase send");
    assert.match(await f.handle("7pollbase confirm 12345678"),/ACK de entrega/);
});
test("uncertain send is never automatically retried",async()=>{
    const f=fixture();
    let attempts=0;f.sock.sendMessage=async()=>{attempts++;throw Error("uncertain");};
    await f.handle("7pollbase send");assert.match(await f.handle("7pollbase confirm 12345678"),/incerto/);
    await f.handle("7pollbase send");await f.handle("7pollbase confirm 12345678");
    assert.equal(attempts,1);
});
test("native namespace intercepts malformed prefixed confirmation but not chat",()=>{
    assert.equal(recognizesNative({prefix:"7",text:"7pollbase confirm invalid"}),true);
    assert.equal(recognizesNative({prefix:"7",text:"hello"}),false);
});

function relayFixture(overrides={}){
    const generated=[],wrapped=[],relays=[];
    const message={pollCreationMessageV3:{name:"Controle relay",options:[{optionName:"Alfa"},{optionName:"Beta"}],selectableOptionsCount:1}};
    const relayBaileys={...baileys,generateWAMessageContent:async(...args)=>{generated.push(args);return message;},generateWAMessageFromContent:(jid,content,options)=>{wrapped.push([jid,content,options]);return {key:{remoteJid:jid,fromMe:true,id:"native-test-message"},message:content};}};
    const f=fixture({config:nativeConfig({...env,BOT_DEV_POLL_BASELINE_TRANSPORT:"relay"},"main"),baileys:relayBaileys,...overrides});
    f.sock.relayMessage=async(...args)=>{relays.push(args);return f.key.id;};
    return {...f,generated,wrapped,relays,message};
}
test("relay transport must be explicitly selected and valid",()=>{
    assert.equal(nativeConfig(env,"main").transport,"native");
    assert.equal(nativeConfig({...env,BOT_DEV_POLL_BASELINE_TRANSPORT:"relay"},"main").transport,"relay");
    assert.throws(()=>nativeConfig({...env,BOT_DEV_POLL_BASELINE_TRANSPORT:"invalid"},"main"),/invalid_baseline_transport/);
});
test("relay control uses only native generators and relayMessage with exact scoped key",async()=>{
    const f=relayFixture();
    assert.match(await f.handle("7pollbase status"),/Controle relay/);
    await f.handle("7pollbase send");
    assert.equal(f.relays.length,0);
    assert.match(await f.handle("7pollbase confirm 12345678"),/sem ACK/);
    assert.deepEqual(f.generated,[[{poll:{name:"Controle relay",values:["Alfa","Beta"],selectableCount:1}},{}]]);
    assert.deepEqual(f.wrapped,[[chat,f.message,{userJid:account}]]);
    assert.deepEqual(f.relays,[[chat,f.message,{messageId:f.key.id,additionalNodes:[{tag:"meta",attrs:{polltype:"creation"}}]}]]);
    assert.equal(f.sends.length,0);
    await f.handle("7pollbase send");await f.handle("7pollbase confirm 12345678");
    assert.equal(f.relays.length,1);
});
test("relay ACK before return is preserved rather than downgraded",async()=>{
    const f=relayFixture();
    f.sock.relayMessage=async()=>{f.b.updates([{key:f.key,update:{status:Status.DELIVERY_ACK}}]);return f.key.id;};
    await f.handle("7pollbase send");
    assert.match(await f.handle("7pollbase confirm 12345678"),/ACK de entrega/);
    assert.deepEqual(f.reports,["submitting","delivery_ack"]);
});
test("relay result with mismatched ID is uncertain and is not retried",async()=>{
    const f=relayFixture();
    let count=0;f.sock.relayMessage=async()=>{count++;return "other";};
    await f.handle("7pollbase send");assert.match(await f.handle("7pollbase confirm 12345678"),/incerto/);
    await f.handle("7pollbase send");await f.handle("7pollbase confirm 12345678");
    assert.equal(count,1);
});
test("relay never sends when authorization changes while generating",async()=>{
    let release;
    const f=relayFixture({baileys:{...baileys,generateWAMessageContent:()=>new Promise(resolve=>{release=resolve;}),generateWAMessageFromContent:()=>({key:{remoteJid:chat,fromMe:true,id:"native-test-message"},message:{pollCreationMessageV3:{}}})}});
    await f.handle("7pollbase send");
    const confirmation=f.handle("7pollbase confirm 12345678");
    await Promise.resolve();
    f.disable();release({});
    assert.match(await confirmation,/incerto/);
    assert.equal(f.relays.length,0);
});
