"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {scopeFor,createMemoryStore,createConversationMemory,TTL,PERSIST_TTL,LIMIT}=require("../src/utils/aiMemory");
const ctx={sessionId:"bot1",chat:"123@s.whatsapp.net",sender:"123@s.whatsapp.net"};
const scope=scopeFor(ctx);
function fixture(t){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ai-memory-"));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    let time=1000;
    const file=path.join(dir,"memory.json"),now=()=>time;
    const open=()=>{const store=createMemoryStore(file,now);return {store,memory:createConversationMemory({store,now})};};
    return {file,open,advance:ms=>{time+=ms;}};
}
test("identity is separated by session, chat and sender; socket fallback excludes device suffix",()=>{
    for(const variant of [{sessionId:"bot2"},{chat:"456@s.whatsapp.net"},{sender:"456@s.whatsapp.net"}]) assert.notEqual(scopeFor({...ctx,...variant}).key,scope.key);
    assert.equal(scopeFor({...ctx,sessionId:null,sock:{user:{id:"123:5@s.whatsapp.net"}}}).key,scopeFor({...ctx,sessionId:null,sock:{user:{id:"123@s.whatsapp.net"}}}).key);
    assert.throws(()=>scopeFor({...ctx,sessionId:null}));
});
test("memory defaults to RAM and expires without writing a file",t=>{
    const f=fixture(t),{memory}=f.open();
    assert.equal(memory.info(scope).enabled,false);
    memory.complete(memory.begin(scope),"oi","e aí");
    assert.equal(memory.begin(scope).history.length,2);
    assert.equal(fs.existsSync(f.file),false);
    assert.equal(f.open().memory.info(scope).messages,0);
    f.advance(TTL+1);
    assert.equal(memory.info(scope).messages,0);
});
test("opt-in persists bounded context across new instances and keeps scopes separate",t=>{
    const f=fixture(t),{memory}=f.open();
    memory.complete(memory.begin(scope),"before consent","not saved");
    memory.enable(scope);
    for(let i=0;i<9;i++)memory.complete(memory.begin(scope),"question "+i,"answer "+i);
    const reopened=f.open().memory;
    const task=reopened.begin(scope);
    assert.equal(task.history.length,LIMIT);
    assert.equal(task.history[0].content,"question 3");
    assert.ok(!JSON.stringify(task.history).includes("before consent"));
    reopened.abort(task);
    const other=scopeFor({...ctx,sessionId:"bot2"});
    assert.equal(reopened.info(other).messages,0);
    assert.equal(reopened.info(other).enabled,false);
    assert.equal(fs.statSync(f.file).mode&0o777,0o600);
});
test("group messages never enter persistent storage",t=>{
    const f=fixture(t),{memory}=f.open(),group=scopeFor({...ctx,chat:"123@g.us"});
    assert.throws(()=>memory.enable(group),/private chat/);
    memory.complete(memory.begin(group),"group question","response");
    assert.equal(memory.info(group).messages,2);
    assert.equal(fs.existsSync(f.file),false);
});
test("clear and opt-out invalidate in-flight work and cannot resurrect history",t=>{
    const f=fixture(t),{memory}=f.open();
    memory.enable(scope);
    let task=memory.begin(scope);
    assert.throws(()=>memory.begin(scope),{code:"busy"});
    memory.clear(scope);
    assert.equal(memory.complete(task,"stale","stale"),false);
    assert.equal(memory.info(scope).enabled,true);
    assert.equal(memory.info(scope).messages,0);
    task=memory.begin(scope);
    memory.disable(scope);
    memory.enable(scope);
    assert.equal(memory.complete(task,"stale","stale"),false);
    assert.equal(f.open().memory.info(scope).messages,0);
    memory.disable(scope);
    assert.equal(f.open().memory.info(scope).enabled,false);
});
test("persistent TTL removes expired turns from file and preserves opt-in",t=>{
    const f=fixture(t),{memory}=f.open();
    memory.enable(scope);
    memory.complete(memory.begin(scope),"expire me","ok");
    f.advance(PERSIST_TTL+1);
    const reopened=f.open().memory;
    assert.deepEqual(reopened.info(scope),{enabled:true,messages:0});
    assert.ok(!fs.readFileSync(f.file,"utf8").includes("expire me"));
});
test("cross-instance clear invalidates saved revision and corruption fails closed",t=>{
    const f=fixture(t),a=f.open().memory,b=f.open().memory;
    a.enable(scope);
    const task=a.begin(scope);
    b.clear(scope);
    assert.equal(a.complete(task,"old","old"),false);
    fs.writeFileSync(f.file,"{invalid");
    assert.throws(()=>a.begin(scope));
    assert.equal(fs.readFileSync(f.file,"utf8"),"{invalid");
});

test("opt-in degraded conversation ignores stale RAM and never overwrites corrupt history",t=>{
    const f=fixture(t),{memory}=f.open();
    memory.complete(memory.begin(scope),"old conversation","old response");
    fs.writeFileSync(f.file,"{invalid");
    assert.throws(()=>memory.begin(scope));
    const task=memory.begin(scope,{allowDegraded:true});
    assert.equal(task.degraded,true);
    assert.deepEqual(task.history,[]);
    assert.throws(()=>memory.begin(scope,{allowDegraded:true}),{code:"busy"});
    assert.equal(memory.complete(task,"new question","new answer"),false);
    assert.equal(fs.readFileSync(f.file,"utf8"),"{invalid");
    fs.unlinkSync(f.file);
    const next=memory.begin(scope);
    assert.equal(next.degraded,false);
    assert.deepEqual(next.history,[]);
    memory.abort(next);
});
test("failed persistent write releases conversation lock without replacing prior history",()=>{
    const existing=[{role:"user",content:"old",at:1000},{role:"assistant",content:"answer",at:1000}];
    const memory=createConversationMemory({now:()=>1000,store:{get:()=>({revision:"fixture",messages:existing}),commit:()=>{throw Error("write failed");}}});
    const task=memory.begin(scope);
    assert.throws(()=>memory.complete(task,"new","new answer"),/write failed/);
    const next=memory.begin(scope);
    assert.deepEqual(next.history,existing);
    memory.abort(next);
});
