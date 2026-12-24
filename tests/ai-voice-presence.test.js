"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {startTyping,withTyping}=require("../src/utils/aiTypingPresence");
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
    const events=[];
    const ctx={chat:"123-456@g.us",sock:{sendPresenceUpdate:async(type,chat)=>events.push([type,chat])}};
    return {ctx,events,types:()=>events.map(e=>e[0])};
}
test("voice presence uses Baileys recording and clears it after success or failure",async()=>{
    const f=fixture();
    await withTyping(f.ctx,async()=>{await flush();assert.deepEqual(f.types(),["recording"]);},{type:"recording"});
    await flush();
    assert.deepEqual(f.types(),["recording","paused"]);
    await assert.rejects(withTyping(f.ctx,async()=>{await flush();throw Error("fixture");},{type:"recording"}),/fixture/);
    await flush();
    assert.deepEqual(f.types(),["recording","paused","recording","paused"]);
    assert.ok(f.events.every(e=>e[1]===f.ctx.chat));
});
test("ordinary text defaults to composing; overlapping voice takes priority then restores text",async()=>{
    const f=fixture(),stopText=startTyping(f.ctx);
    await flush();
    const stopVoice=startTyping(f.ctx,{type:"recording"});
    await flush();
    assert.deepEqual(f.types(),["composing","recording"]);
    stopVoice();await flush();
    assert.deepEqual(f.types(),["composing","recording","composing"]);
    stopText();await flush();
    assert.deepEqual(f.types(),["composing","recording","composing","paused"]);
});
test("recording presence remains scoped and overlapping voice does not pause early",async()=>{
    const f=fixture();
    const first=startTyping(f.ctx,{type:"recording"});
    const second=startTyping(f.ctx,{type:"recording"});
    await flush();
    first();await flush();assert.deepEqual(f.types(),["recording"]);
    second();await flush();assert.deepEqual(f.types(),["recording","paused"]);
    assert.throws(()=>startTyping(f.ctx,{type:"available"}),/Invalid chat presence/);
});
