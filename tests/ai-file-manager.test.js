"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {createFileManager}=require("../src/utils/aiFileManager");
const chat="123@s.whatsapp.net";
const ctx={chat,isOwner:true,isGroup:false,message:{key:{remoteJid:chat,fromMe:false}}};
const source="const x=1;";
const sha256=crypto.createHash("sha256").update(source).digest("hex");
const inspectSource=async()=>({path:"src/commands/member/ping.js",source,sha256});
test("reviewed import and edits retain original hash and reject stale revisions",async()=>{
    const m=await createFileManager(ctx,{inspectSource});
    try{
        const initial=await m.importReviewed("ping");
        assert.equal(initial.changed,false);
        const edit=await m.edit(initial.name,initial.currentHash,"const x=2;");
        assert.equal(edit.changed,true);assert.equal(edit.originalHash,sha256);
        await assert.rejects(m.edit(initial.name,sha256,"const x=3;"),/edit_conflict/);
        assert.equal((await m.read(initial.name)).source,"const x=2;");
        await assert.rejects(m.importReviewed("ping"),/already_exists/);
    }finally{await m.close();}
});
test("new drafts restricted to reviewed categories and isolated per manager",async()=>{
    const a=await createFileManager(ctx),b=await createFileManager(ctx);
    try{
        const name="src/commands/member/example.js";
        assert.equal((await a.create(name,"module.exports={}")).originalHash,null);
        await assert.rejects(b.read(name),/unknown_file/);
        for(const n of ["../x.js","src/commands/owner/x.js","src/commands/member/ping.js",".env"])await assert.rejects(a.create(n,"x"),/invalid_new_file/);
        assert.equal((await a.list()).length,1);
    }finally{await a.close();await b.close();}
    await assert.rejects(a.list(),/closed_manager/);
});
test("owner private authorization and snapshot integrity required",async()=>{
    await assert.rejects(createFileManager({...ctx,isOwner:false}),/forbidden/);
    const m=await createFileManager(ctx,{inspectSource:async()=>({path:"src/commands/member/ping.js",source,sha256:"wrong"})});
    try{await assert.rejects(m.importReviewed("ping"),/invalid_snapshot/);assert.deepEqual(await m.list(),[]);}finally{await m.close();}
});
