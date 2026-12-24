"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {mediaEnabled}=require("../src/utils/aiMediaRuntime");
test("multimodal opt-in does not require developer orchestration",()=>{
    assert.equal(mediaEnabled({BOT_AI_MULTIMODAL:"true",BOT_DEV_ORCHESTRATOR:"false"}),true);
    assert.equal(mediaEnabled({BOT_AI_MULTIMODAL:"false",BOT_DEV_ORCHESTRATOR:"false"}),false);
    assert.equal(mediaEnabled({}),false);
    assert.equal(mediaEnabled({BOT_DEV_ORCHESTRATOR:"true"}),true);
    assert.equal(mediaEnabled({BOT_AI_MULTIMODAL:"yes"}),false);
});
