"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createPatch,applyPatch,preview}=require("../src/utils/aiPatchEngine");
const {createFileManager}=require("../src/utils/aiFileManager");
test("round trips insertions, removals, CRLF and missing final newline",()=>{
    for(const [a,b] of [["","x"],["x\n",""],["a\r\nb\r\n","a\r\nc"],["a\nb\n","z\na\nb\n"],["same","same"]]){
        const p=createPatch(a,b);assert.equal(applyPatch(a,p),b);
    }
    const p=createPatch("a\nb\n","a\nc\n");assert.equal(p.added,1);assert.equal(p.removed,1);
});
test("rejects stale base, modified operations and incorrect hashes",()=>{
    const p=createPatch("a\n","b\n");
    assert.throws(()=>applyPatch("z\n",p),/patch_conflict/);
    assert.throws(()=>applyPatch("a\n",{...p,resultHash:"0".repeat(64)}),/invalid_patch/);
    assert.throws(()=>applyPatch("a\n",{...p,operations:[{kind:"remove",line:"z\n"},{kind:"add",line:"b\n"}]}),/patch_conflict/);
    assert.throws(()=>applyPatch("a\n",{...p,added:0}),/invalid_patch/);
});
test("bounds source and comparison cost",()=>{
    assert.throws(()=>createPatch("x".repeat(65537),""),/invalid_source/);
    assert.throws(()=>createPatch("x\n".repeat(1001),""),/diff_limit/);
    assert.throws(()=>createPatch("x\n".repeat(1000),"y\n".repeat(1000)),/diff_limit/);
});
test("preview escapes controls and bounds output",()=>{
    const p=createPatch("","\x1b[31m"+("x".repeat(200)));
    const r=preview(p);assert.equal(r.truncated,true);assert.ok(!r.text.includes("\x1b"));assert.ok(r.text.startsWith("+ "));
});
test("applies patch to draft only and rejects replay",async()=>{
    const chat="123@s.whatsapp.net";
    const m=await createFileManager({chat,isOwner:true,isGroup:false,message:{key:{remoteJid:chat,fromMe:false}}});
    try{
        const name="src/commands/member/example.js";
        await m.create(name,"module.exports=1;\n");
        const p=createPatch("module.exports=1;\n","module.exports=2;\n");
        const edited=await m.applyPatch(name,p);
        assert.equal(edited.currentHash,p.resultHash);
        assert.equal((await m.read(name)).source,"module.exports=2;\n");
        await assert.rejects(m.applyPatch(name,p),/patch_conflict/);
    }finally{await m.close();}
});
