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
