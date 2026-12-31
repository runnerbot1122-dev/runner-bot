"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {rawCode,autoReturn,groupRuntimeEnabled}=require("../src/utils/aiCodyConsoleSyntax");
test("single expressions return values; statements retain original source",()=>{
    assert.equal(autoReturn("2+3"),"return (\n2+3\n);");
    assert.equal(autoReturn("({ok:true})"),"return (\n({ok:true})\n);");
    assert.equal(autoReturn("const x=2;\nreturn x;"),"const x=2;\nreturn x;");
    assert.equal(rawCode("$1+1").language,"javascript_async");
    assert.throws(()=>rawCode("$\0"),/invalid_source/);
});
test("groups enabled unless explicitly disabled",()=>{
    assert.equal(groupRuntimeEnabled({}),true);
    assert.equal(groupRuntimeEnabled({BOT_DEV_GROUP_RUNTIME:"false"}),false);
});
