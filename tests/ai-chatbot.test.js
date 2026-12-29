"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {createSettingsStore,addressed,decide,createLimiter,createRouter}=require("../src/utils/aiChatbot");
const ctx={sessionId:"bot1",chat:"123@g.us",sender:"222@s.whatsapp.net",isOwner:false,text:"oi",sock:{user:{id:"111:3@s.whatsapp.net",lid:"999@lid"}},message:{key:{fromMe:false,id:"one"},message:{conversation:"oi"}}};
const owner={...ctx,sender:"333@s.whatsapp.net",isOwner:true};
const config=(mode,explicit=true)=>({mode,sticker:"deboche",explicit});
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ai-chatbot-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return path.join(dir,"settings.json");}
test("owner configuration persists and cannot be changed by admins or members",t=>{
    const file=fixture(t),store=createSettingsStore(file);
    assert.deepEqual(store.get(ctx),config("owner",false));
    assert.throws(()=>store.set({...ctx,isAdmin:true},{mode:"all"}),/Owner required/);
    assert.throws(()=>store.set(owner,{mode:"dev"}),/Invalid chatbot settings/);
    store.set(owner,{sticker:"silencio"});
    assert.equal(store.get(owner).explicit,false);
    store.set(owner,{mode:"tag"});
    const reopened=createSettingsStore(file);
    assert.equal(reopened.get(ctx).mode,"tag");
    assert.equal(reopened.get(ctx).sticker,"silencio");
    assert.equal(reopened.get({...ctx,sessionId:"bot2"}).mode,"owner");
    assert.equal(reopened.get({...ctx,chat:"456@g.us"}).mode,"owner");
    assert.equal(fs.statSync(file).mode&0o777,0o600);
});
test("name, mentions and replies match exact identities and dynamic name",()=>{
    assert.equal(addressed({...ctx,text:"  Bot Alpha, e aí?"},"Bot Alpha"),true);
    assert.equal(addressed({...ctx,text:"Bot Alphabeta"},"Bot Alpha"),false);
    assert.equal(addressed({...ctx,text:"bot alpha"},"Outro nome"),false);
    const meta=info=>({...ctx,message:{...ctx.message,message:{extendedTextMessage:{text:"oi",contextInfo:info}}}});
    assert.equal(addressed(meta({mentionedJid:["111@s.whatsapp.net"]}),"Bot Alpha"),true);
    assert.equal(addressed(meta({mentionedJid:["999@lid"]}),"Bot Alpha"),true);
    assert.equal(addressed(meta({mentionedJid:["111@lid"]}),"Bot Alpha"),false);
    assert.equal(addressed(meta({stanzaId:"abc",participant:"111@s.whatsapp.net",quotedMessage:{conversation:"oi"}}),"Bot Alpha"),true);
    assert.equal(addressed(meta({participant:"111@s.whatsapp.net"}),"Bot Alpha"),false);
    assert.equal(addressed({...ctx,text:"A+B?"},"A+B"),true);
});
test("owner mode does not permit nonowner opt-in bypass; tag and all behave differently",()=>{
    assert.equal(decide(ctx,config("owner"),"Bot Alpha",true),"ignore");
    assert.equal(decide({...ctx,text:"Bot Alpha oi"},config("owner"),"Bot Alpha",true),"sticker");
    assert.equal(decide(owner,config("owner"),"Bot Alpha"),"ai");
    assert.equal(decide(owner,config("owner",false),"Bot Alpha"),"ignore");
    assert.equal(decide(owner,config("owner",false),"Bot Alpha",true),"ai");
    assert.equal(decide({...owner,chat:"333@s.whatsapp.net"},config("owner",false),"Bot Alpha"),"ai");
    assert.equal(decide(ctx,config("tag"),"Bot Alpha",true),"ignore");
    assert.equal(decide({...ctx,text:"Bot Alpha oi"},config("tag"),"Bot Alpha"),"ai");
    assert.equal(decide(ctx,config("all"),"Bot Alpha"),"ai");
    assert.equal(decide(owner,config("off"),"Bot Alpha",true),"ignore");
});
test("commands, own messages, untrusted chat and internal events never enter auto AI",()=>{
    for(const patch of [{isCommand:true},{isInternal:true},{sender:"111@s.whatsapp.net"},{chat:"status@broadcast"},{message:{key:{fromMe:true,id:"x"}}},{message:{key:{id:"x"}}},{text:""}]){
        assert.equal(decide({...ctx,...patch},config("all"),"Bot Alpha"),"ignore");
    }
});
test("cooldown and duplicate suppression operate before dispatch",()=>{
    let time=100000;const allow=createLimiter(()=>time);
    assert.equal(allow(ctx,"sticker"),true);
    assert.equal(allow(ctx,"sticker"),false);
    const next={...ctx,message:{...ctx.message,key:{fromMe:false,id:"two"}}};
    time+=1000;assert.equal(allow(next,"sticker"),false);
    time+=16000;assert.equal(allow(next,"sticker"),false);
    assert.equal(allow({...next,message:{key:{fromMe:false,id:"three"}}},"sticker"),true);
});
test("nonowner mention routes exclusively to sticker, even with active continuous mode",async()=>{
    let ai=0,stickers=0;
    const route=createRouter({settings:{get:()=>config("owner")},allow:()=>true,botName:()=>"Bot Alpha",
        getMode:()=>({provider:"groq"}),answer:async()=>{ai++;},sendSticker:async(_,style)=>{assert.equal(style,"deboche");stickers++;}});
    assert.equal(await route(ctx),false);
    assert.equal(await route({...ctx,text:"Bot Alpha oi"}),true);
    assert.equal(ai,0);assert.equal(stickers,1);
    assert.equal(await route(owner),true);assert.equal(ai,1);
});
test("generated original stickers are valid distinct 512x512 WebP images",async()=>{
    const {stickerBytes}=require("../src/utils/aiNaturalConversation");
    const sharp=require("sharp");
    const a=await stickerBytes("deboche"),b=await stickerBytes("silencio");
    assert.notDeepEqual(a,b);
    for(const bytes of [a,b]){
        const meta=await sharp(bytes).metadata();
        assert.equal(meta.format,"webp");assert.equal(meta.width,512);assert.equal(meta.height,512);
    }
});

test("typing presence begins with actual response work and stops on success or failure",async()=>{
    const {withTyping}=require("../src/utils/aiTypingPresence");
    const events=[],c={chat:"123@g.us",sock:{async sendPresenceUpdate(type,jid){events.push([type,jid]);}}};
    const flush=()=>new Promise(resolve=>setImmediate(resolve));
    assert.equal(await withTyping(c,async()=>{await flush();assert.deepEqual(events,[["composing",c.chat]]);return 42;}),42);
    await flush();
    assert.deepEqual(events,[["composing",c.chat],["paused",c.chat]]);
    events.length=0;
    await assert.rejects(withTyping(c,async()=>{await flush();throw Error("failed");}),/failed/);
    await flush();
    assert.deepEqual(events,[["composing",c.chat],["paused",c.chat]]);
});
test("typing presence does not block responses or stop an overlapping answer",async()=>{
    const {startTyping,withTyping}=require("../src/utils/aiTypingPresence");
    const events=[],c={chat:"123@g.us",sock:{async sendPresenceUpdate(type){events.push(type);}}};
    const flush=()=>new Promise(resolve=>setImmediate(resolve));
    const a=startTyping(c),b=startTyping(c);
    await flush();a();a();await flush();
    assert.deepEqual(events,["composing"]);
    b();await flush();assert.deepEqual(events,["composing","paused"]);
    assert.equal(await withTyping({...c,sock:{async sendPresenceUpdate(){throw Error("offline");}}},async()=>123),123);
    assert.equal(await withTyping({...c,sock:{sendPresenceUpdate:()=>new Promise(()=>{})}},async()=>456),456);
    assert.equal(await withTyping({...c,chat:"status@broadcast"},async()=>789),789);
});

test("natural developer converts explicit named commands and user-provided test cases only",()=>{
    const {parseNaturalDeveloper:parse}=require("../src/utils/aiNaturalDeveloper");
    const p=parse("Ei Bot Alpha, cria um comando chamado dobro que dobre o número informado casos: 2 -> 4; 5 -> 10","Bot Alpha");
    assert.ok(p.command.startsWith("\\ ai build src/commands/member/dobro.js\n"));
    assert.deepEqual(JSON.parse(p.command.split("\n")[1]),{task:"dobre o número informado",cases:[{args:["2"],expected:"4"},{args:["5"],expected:"10"}]});
    const auto=parse("cria um comando teste que responda oi");
    assert.ok(auto.command.startsWith("\\ ai build src/commands/member/teste.js\n"));
    assert.deepEqual(JSON.parse(auto.command.split("\n")[1]),{task:"responda oi",autoCases:true});
    assert.ok(parse("Quero que vc crie um comando dobro que dobre um número").command.includes("autoCases"));
    assert.equal(parse("não quero que vc crie um comando dobro que dobre um número"),null);
    assert.equal(parse("corrige o rascunho dobro").command,"\\ ai fix src/commands/member/dobro.js");
    assert.equal(parse("analisa o rascunho dobro").command,"\\ ai diagnose src/commands/member/dobro.js");
    assert.ok(parse("testa o rascunho dobro com casos: 2 -> 4").command.startsWith("\\ ai test "));
    assert.ok(parse("cria um comando teste que responda oi casos: inválido").error);
    for(const text of ["não cria um comando teste que responda oi","exemplo: cria um comando teste que responda oi","cria um comando ../ping que responda oi","publica o rascunho dobro","cria um comando teste que responda oi\nconfirmar alteração"])assert.equal(parse(text),null,text);
});
test("natural developer requires verified exact owner, correct group opt-in and never dispatches invalid cases",async()=>{
    const {createNaturalDeveloper}=require("../src/utils/aiNaturalDeveloper");
    const calls=[],messages=[];
    const run=createNaturalDeveloper({enabled:()=>true,groupEnabled:()=>true,dispatch:async c=>{calls.push(c);return true;}});
    const chat="123-456@g.us",sender="333@s.whatsapp.net";
    const ctx={chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"test",prefix:"7",text:"cria um comando teste que responda oi",message:{key:{id:"abc",remoteJid:chat,participant:sender,fromMe:false}},sock:{sendMessage:async(jid,m)=>messages.push([jid,m])}};
    for(const patch of [{isOwner:false},{naturalOwnerVerified:false},{sender:"444@s.whatsapp.net"},{isInternal:true},{isCommand:true}])assert.equal(await run({...ctx,...patch}),false);
    assert.equal(await createNaturalDeveloper({enabled:()=>true,dispatch:async()=>{throw Error("unexpected");}})(ctx),false);
    assert.equal(await run(ctx),true);assert.equal(calls.length,1);
    assert.equal(calls[0].chat,chat);assert.equal(calls[0].sender,sender);assert.equal(calls[0].message,ctx.message);
    assert.equal(await run({...ctx,text:"cria um comando teste que responda oi casos: inválido"}),true);
    assert.equal(calls.length,1);assert.equal(messages[0][0],chat);
    const pv={...ctx,chat:sender,isGroup:false,message:{key:{id:"pv",remoteJid:sender,fromMe:false}}};
    assert.equal(await run(pv),true);assert.equal(calls.length,2);assert.equal(calls[1].chat,sender);
});

test("private verified owner receives bounded feedback for a new throttled message but not duplicates",async()=>{
 let time=100000,answers=0,notices=0;const allow=createLimiter(()=>time);
 const route=createRouter({settings:{get:()=>config("owner")},allow,botName:()=>"Bot Alpha",getMode:()=>null,answer:async()=>{answers++;},sendSticker:async()=>assert.fail("unexpected sticker"),onThrottle:async()=>{notices++;}});
 const make=id=>({...owner,chat:owner.sender,isGroup:false,naturalOwnerVerified:true,message:{key:{id,remoteJid:owner.sender,fromMe:false},message:{conversation:"oi"}}});
 await route(make("one"));time+=1000;await route(make("two"));await route(make("two"));await route(make("three"));
 assert.equal(answers,1);assert.equal(notices,1);
 time+=8000;await route(make("two"));assert.equal(answers,1);assert.equal(notices,1);
 await route(make("four"));assert.equal(answers,2);
});
test("throttle feedback does not widen group or unverified owner access",async()=>{
 let time=100000,answers=0,notices=0;const allow=createLimiter(()=>time);
 const route=createRouter({settings:{get:()=>config("owner")},allow,botName:()=>"Bot Alpha",getMode:()=>null,answer:async()=>{answers++;},sendSticker:async()=>{},onThrottle:async()=>{notices++;}});
 const base={...owner,chat:owner.sender,isGroup:false,naturalOwnerVerified:false};
 const make=(c,id)=>({...c,message:{key:{id,remoteJid:c.chat,fromMe:false},message:{conversation:"oi"}}});
 await route(make(base,"one"));await route(make(base,"two"));
 await route(make({...owner,isGroup:true,naturalOwnerVerified:true},"three"));await route(make({...owner,isGroup:true,naturalOwnerVerified:true},"four"));
 assert.equal(answers,2);assert.equal(notices,0);
});
test("uncertain throttle feedback is consumed without retry or dispatch",async()=>{
 let time=100000,answers=0,notices=0;const allow=createLimiter(()=>time);
 const route=createRouter({settings:{get:()=>config("owner")},allow,botName:()=>"Bot Alpha",getMode:()=>null,answer:async()=>{answers++;},sendSticker:async()=>{},onThrottle:async()=>{notices++;throw Error("fixture");}});
 const make=id=>({...owner,chat:owner.sender,isGroup:false,naturalOwnerVerified:true,message:{key:{id,remoteJid:owner.sender,fromMe:false},message:{conversation:"oi"}}});
 await route(make("one"));time+=1000;
 assert.equal(await route(make("two")),true);assert.equal(await route(make("two")),true);
 assert.equal(answers,1);assert.equal(notices,1);
});
