"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {readConfig,createCanary}=require("../src/utils/aiPollCanary");
const {createDevelopmentPollStore}=require("../src/utils/aiPollDevelopmentStore");
const account="12025550101@s.whatsapp.net";
const phone="12025550102@s.whatsapp.net";
const lid="12345678901234@lid";
const env={BOT_DEV_POLL_ACCEPTANCE:"true",BOT_DEV_POLL_SINGLE_SESSION_ACK:"true",BOT_DEV_POLL_TEST_SESSION:"main",BOT_DEV_POLL_TEST_SENDER:"12025550101",BOT_DEV_POLL_TEST_RECIPIENT:"12025550102"};
const baileys={jidNormalizedUser:id=>id,proto:{Message:{encode(){},decode(){}}}};
test("recipient LID is explicit and exact; phone default remains",()=>{
    assert.equal(readConfig(env,"main").chat,phone);
    assert.equal(readConfig({...env,BOT_DEV_POLL_TEST_RECIPIENT_LID:lid},"main").chat,lid);
    for(const bad of ["",phone,"12345@g.us","12345:7@lid"," 12345@lid",null]){
        assert.throws(()=>readConfig({...env,BOT_DEV_POLL_TEST_RECIPIENT_LID:bad},"main"),/invalid_canary_config/);
    }
});
test("LID store requires explicit opt-in",()=>{
    const options={offline:true,baileys,sessionId:"main",chat:lid};
    assert.throws(()=>createDevelopmentPollStore(options),/invalid_store_config/);
    assert.equal(createDevelopmentPollStore({...options,allowLid:true}).size(),0);
});
test("canary accepts only exact owner LID in private bound session",async()=>{
    const config=readConfig({...env,BOT_DEV_POLL_TEST_RECIPIENT_LID:lid},"main");
    let enabled=true;
    const c=createCanary({baileys,config,enabled:()=>enabled});
    const sock={user:{id:account}};
    const binding=c.bind(sock);
    binding.open();
    const ctx={sock,sessionId:"main",chat:lid,sender:lid,isOwner:true,isGroup:false,prefix:"7",text:"7polltest status",message:{key:{remoteJid:lid,fromMe:false,id:"test"}}};
    assert.match(await c.handle(ctx),/disponível/);
    for(const chat of [phone,"987654321@lid","12345@g.us"]){
        assert.equal(await c.handle({...ctx,chat,sender:chat,message:{key:{...ctx.message.key,remoteJid:chat}}}),null);
    }
    for(const override of [{isOwner:false},{isGroup:true},{sessionId:"other"},{sender:phone},{sock:{}},{message:{key:{...ctx.message.key,fromMe:true}}}]){
        assert.equal(await c.handle({...ctx,...override}),null);
    }
    enabled=false;
    assert.equal(await c.handle(ctx),null);
    enabled=true;
    binding.close();
    assert.equal(await c.handle(ctx),null);
});
