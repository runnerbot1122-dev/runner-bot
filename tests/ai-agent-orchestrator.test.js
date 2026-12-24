"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {parseSequence}=require("../src/utils/aiAgentOrchestrator");
const {createAgent,directCall}=require("../src/utils/aiFunctionCalling");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const chat="123@s.whatsapp.net";
const ctx={chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",sock:{},sessionId:"bot",message:{key:{id:"1",remoteJid:chat,fromMe:false}}};
const name="Bot Alpha";
const sequence="Bot Alpha, analisa o código do ping e depois verifica a sintaxe do ping";
function fixture({runner,omit=[]}={}){
    const calls=[],fallbacks=[],plans=[];
    const loader=new Map(["devinspect","devcheck","devhost","devgithub","devupdate"].filter(k=>!omit.includes(k)).map(k=>[k,{category:"owner",execute(){}}]));
    loader.set("ping",{category:"member",execute(){}});
    const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return runner?runner(c):{status:"completed"};}});
    const agent=createAgent({registry,botName:()=>name,plan:async()=>{plans.push(true);return {text:"ordinary conversation"};}});
    const ask=(text,patch={})=>agent({ctx:{...ctx,text,...patch},messages:[{role:"user",content:text}],provider:"gemini",fallback:async()=>{fallbacks.push(true);return {text:"fallback"};}});
    return {calls,fallbacks,plans,ask};
}
test("explicit sequence uses fixed read-only calls, in order, and returns a truthful summary",async()=>{
    const f=fixture();
    const parsed=parseSequence(sequence,name,directCall);
    assert.deepEqual(parsed.requests,[{name:"inspect_code",arguments:{target:"ping"}},{name:"check_code_syntax",arguments:{target:"ping"}}]);
    const result=await f.ask(sequence);
    assert.deepEqual(f.calls.map(c=>[c.command,c.args]),[["devinspect",["ping"]],["devcheck",["ping"]]]);
    assert.match(result.text,/2\/2 consultas executadas/);
    assert.equal(result.toolDelivered,undefined);
    assert.ok(f.calls.every(c=>c.chat===chat&&c.isOwner===true&&c.aiToolCall===true));
    assert.equal(f.plans.length+f.fallbacks.length,0);
});
test("three distinct diagnostics can chain without sending information back to the model",async()=>{
    const f=fixture();
    const result=await f.ask("mostra o uptime e mostra o consumo de memória e depois verifica o CI");
    assert.match(result.text,/3\/3/);
    assert.deepEqual(f.calls.map(c=>[c.command,c.args]),[["devhost",["status"]],["devhost",["resources"]],["devgithub",["ci"]]]);
    assert.equal(f.plans.length,0);
});
test("mixed, duplicate, excessive and unavailable sequences fail before first dispatch",async()=>{
    const f=fixture();
    for(const text of ["analisa o código do ping e depois execute ping","analisa o código do ping e depois reinicia o bot","verifica o CI e verifica o CI","mostra o uptime e mostra o consumo de memória e verifica o CI e verifica as atualizações"]){
        assert.match((await f.ask(text)).text,/até três consultas/);
    }
    const missing=fixture({omit:["devcheck"]});
    assert.match((await missing.ask(sequence)).text,/Nenhuma etapa foi iniciada/);
    assert.equal(f.calls.length+missing.calls.length+f.plans.length+missing.plans.length,0);
});
test("nonowner and group cannot execute composite developer operations",async()=>{
    const f=fixture();
    assert.equal((await f.ask(sequence,{isOwner:false})).text,"fallback");
    const g="123@g.us";
    assert.match((await f.ask(sequence,{chat:g,isGroup:true,message:{key:{id:"1",remoteJid:g,fromMe:false}}})).text,/privado do dono/);
    assert.equal(f.calls.length,0);
});
test("failed or uncertain step stops remaining steps without retries",async()=>{
    for(const status of ["handled_error","unconfirmed","throw"]){
        const f=fixture({runner:async c=>{if(c.command==="devcheck"){if(status==="throw")throw Error("uncertain");return {status};}return {status:"completed"};}});
        const result=await f.ask(sequence+" e depois verifica o CI");
        assert.match(result.text,/1\/3 consultas concluídas/);
        assert.deepEqual(f.calls.map(c=>c.command),["devinspect","devcheck"]);
        assert.equal(f.plans.length+f.fallbacks.length,0);
    }
});
test("overlapping sequences in same scope are rejected; lock released after completion",async()=>{
    let release,started;
    const ready=new Promise(r=>{started=r;});
    const wait=new Promise(r=>{release=r;});
    const f=fixture({runner:async c=>{if(c.command==="devinspect"){started();await wait;}return {status:"completed"};}});
    const first=f.ask(sequence);
    await ready;
    assert.match((await f.ask(sequence)).text,/em andamento/);
    release();
    assert.match((await first).text,/2\/2/);
    assert.match((await f.ask(sequence)).text,/2\/2/);
});
test("ordinary text and single commands retain the existing behavior",async()=>{
    const f=fixture();
    assert.equal((await f.ask("oi, tudo bem e você?")).text,"ordinary conversation");
    assert.equal((await f.ask("execute ping")).toolDelivered,true);
    assert.deepEqual(f.calls.map(c=>c.command),["ping"]);
});
