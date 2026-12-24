"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {readCgroupMemory,interpretResources}=require("../src/utils/aiDiagnosticInterpretation");
const {snapshot}=require("../src/utils/aiHostingStatus");
const {createNaturalDiagnostics}=require("../src/utils/aiNaturalDiagnostics");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const MiB=1048576;
const root="/sys/fs/cgroup/";
function fixture(overrides={}){
    const data={"/proc/self/cgroup":"0::/\n","/proc/self/mountinfo":"30 20 0:29 / /sys/fs/cgroup ro - cgroup2 cgroup rw\n",[root+"memory.max"]:String(512*MiB),[root+"memory.current"]:String(480*MiB),...overrides};
    const calls=[];
    const read=(file,max)=>{calls.push(file);if(!Object.hasOwn(data,file))throw Error("unknown path");const value=data[file];if(typeof value!=="string"||Buffer.byteLength(value)>max)throw Error("unavailable");return value;};
    return {read,calls};
}
test("cgroup evidence requires a recognized mount, root membership and a finite numeric limit",()=>{
    const f=fixture();
    assert.deepEqual(readCgroupMemory({platform:"linux",read:f.read}),{scope:"cgroup_v2_root",currentBytes:480*MiB,limitBytes:512*MiB});
    assert.deepEqual(f.calls,["/proc/self/cgroup","/proc/self/mountinfo",root+"memory.max",root+"memory.current",root+"memory.max"]);
    for(const overrides of [{"/proc/self/cgroup":"0::/other\n"},{"/proc/self/mountinfo":"30 20 0:29 /other /sys/fs/cgroup ro - cgroup2 cgroup rw\n"},{[root+"memory.max"]:"max"},{[root+"memory.max"]:"0"},{[root+"memory.current"]:"NaN"},{[root+"memory.current"]:"9007199254740992"}]){
        assert.equal(readCgroupMemory({platform:"linux",read:fixture(overrides).read}),null);
    }
    assert.equal(readCgroupMemory({platform:"win32",read:()=>{throw Error("must not read");}}),null);
});
test("changed limits or unreadable cgroup files do not produce an estimate",()=>{
    let limits=0;const f=fixture();
    assert.equal(readCgroupMemory({platform:"linux",read:(file,max)=>file===root+"memory.max"&&++limits===2?String(1024*MiB):f.read(file,max)}),null);
    assert.equal(readCgroupMemory({platform:"linux",read:()=>{throw Error("unavailable");}}),null);
});
const evidence={rssBytes:180*MiB,heapUsedBytes:60*MiB,heapTotalBytes:90*MiB};
const cgroup=(current,limit)=>({scope:"cgroup_v2_root",currentBytes:current*MiB,limitBytes:limit*MiB});
test("interpretation compares cgroup total with its own limit rather than process RSS",()=>{
    const report=(current,limit)=>interpretResources({...evidence,cgroup:cgroup(current,limit)}).join("\n");
    assert.match(report(480,512),/480\.0 MiB de 512\.0 MiB \(93\.8%\)/);
    assert.match(report(480,512),/90% ou mais/);
    assert.match(report(410,512),/critério indicativo de 80%/);
    assert.match(report(200,512),/abaixo do limiar/);
    assert.match(report(600,512),/117\.2%/);
    assert.match(report(480,512),/não confirma vazamento/);
    assert.match(interpretResources(evidence).join("\n"),/limite de memória/);
    assert.match(interpretResources({...evidence,cgroup:cgroup(1,0)}).join("\n"),/limite de memória/);
    assert.match(interpretResources({}).join("\n"),/Não consegui confirmar/);
});
test("natural chatbot integrates actual structured evidence with interpretation",async()=>{
    const sender="12345678901@s.whatsapp.net";
    const ctx={chat:sender,sender,isOwner:true,isGroup:false,naturalOwnerVerified:true,sessionId:"interpretation-test",prefix:"7",sock:{},message:{key:{id:"1",remoteJid:sender,fromMe:false}},text:"Quero saber se a memória do bot está alta"};
    const registry=createRegistry({loader:new Map([["devhost",{category:"owner",execute(){}}]]),runCommand:async()=>{throw Error("must not dispatch");}});
    const runtime={platform:"linux",memoryUsage:()=>({rss:evidence.rssBytes,heapUsed:evidence.heapUsedBytes,heapTotal:evidence.heapTotalBytes}),cpuUsage:()=>({user:1000000,system:2000000})};
    const natural=createNaturalDiagnostics({registry,readHosting:(c,v)=>snapshot(c,v,{runtime,env:{},readMemory:()=>cgroup(480,512)})});
    const r=await natural(ctx);
    assert.match(r.text,/RSS: 180\.0 MiB/);
    assert.match(r.text,/93\.8%/);
    assert.match(r.text,/Atenção/);
    assert.equal(r.diagnostic,true);
});
