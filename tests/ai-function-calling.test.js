"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {directCall,buildGeminiTools,parseGemini,createAgent}=require("../src/utils/aiFunctionCalling");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const ctx={chat:"123@g.us",sender:"123@s.whatsapp.net",prefix:"7",sock:{},isGroup:true,isOwner:true,sessionId:"bot",message:{key:{id:"message",fromMe:false}},args:[]};
const command={category:"member",execute(){}};
function fixture(plan,runCommand){
    const calls=[],fallbacks=[];
    const registry=createRegistry({loader:new Map([["menu",{category:"menu",execute(){}}],["dado",command],["sorte",command],["ping",command]]),runCommand:runCommand|| (async c=>{calls.push(c);return {status:"completed"};})});
    const agent=createAgent({registry,plan,botName:()=>"Bot Alpha"});
    const ask=(text,patch={})=>agent({ctx:{...ctx,text,...patch},messages:[{role:"user",content:text}],provider:"gemini",fallback:async()=>{fallbacks.push(text);return {text:"fallback"};}});
    return {ask,calls,fallbacks,registry};
}
test("direct command parser accepts natural explicit ping and menu, not discussion or chained commands",()=>{
    assert.deepEqual(directCall("Bot Alpha, execute o comando ping aí","Bot Alpha"),{name:"bot_ping",arguments:{}});
    assert.deepEqual(directCall("Bot Alpha execute o menu atual","Bot Alpha"),{name:"show_menu",arguments:{}});
    assert.deepEqual(directCall("@5511999999999 manda teu menu","Bot Alpha"),{name:"show_menu",arguments:{}});
    for(const text of ["explique o comando ping","não execute o comando ping","execute ping e menu","execute reiniciar","execute ping; eval"])assert.equal(directCall(text,"Bot Alpha"),null);
});
test("direct commands use original runner exactly once, without model or fallback",async()=>{
    const f=fixture(async()=>{throw Error("model must not be called");});
    const result=await f.ask("Bot Alpha, execute o menu atual");
    assert.equal(result.toolDelivered,true);
    assert.equal(f.calls.length,1);assert.equal(f.calls[0].command,"menu");
    assert.equal(f.calls[0].text,"7menu");assert.equal(f.calls[0].chat,ctx.chat);
    assert.equal(f.fallbacks.length,0);
});
test("Gemini function calling maps natural request to registry and does not create duplicate answer",async()=>{
    const f=fixture(async(messages,tools)=>{
        assert.equal(messages.at(-1).content,"quero ver os seus comandos");
        assert.ok(tools.some(t=>t.name==="show_menu"));
        return {call:{name:"show_menu",arguments:{}}};
    });
    assert.equal((await f.ask("quero ver os seus comandos")).toolDelivered,true);
    assert.deepEqual(f.calls.map(c=>c.command),["menu"]);assert.equal(f.fallbacks.length,0);
});
test("nonowner never receives tools, even with explicit command request",async()=>{
    const f=fixture(async()=>{throw Error("must not call planner");});
    assert.equal((await f.ask("execute ping",{isOwner:false,isAdmin:true})).text,"fallback");
    assert.equal(f.calls.length,0);assert.equal(f.fallbacks.length,1);
});
test("unknown tools and injected arguments fail without fallback execution",async()=>{
    for(const call of [{name:"eval",arguments:{}},{name:"show_menu",arguments:{chat:"456@g.us"}}]){
        const f=fixture(async()=>({call}));
        assert.equal((await f.ask("faz isso")).toolDelivered,undefined);
        assert.equal(f.calls.length,0);assert.equal(f.fallbacks.length,0);
    }
});
test("uncertain execution never retries or claims success",async()=>{
    let count=0;
    const f=fixture(async()=>({call:{name:"show_menu",arguments:{}}}),async()=>{count++;throw Error("uncertain delivery");});
    assert.match((await f.ask("quero o menu completo")).text,/Não consegui confirmar/);
    assert.equal(count,1);assert.equal(f.fallbacks.length,0);
});
test("planner failure falls back to conversation; plain response remains plain",async()=>{
    const a=fixture(async()=>{throw Error("offline");});
    assert.equal((await a.ask("oi tudo bem")).text,"fallback");
    const b=fixture(async()=>({text:"tudo certo"}));
    assert.equal((await b.ask("oi tudo bem")).text,"tudo certo");
    assert.equal(b.calls.length,0);
});
test("Gemini declarations and response parsing preserve structured calls and reject incomplete or multiple calls",()=>{
    const f=fixture();
    const tools=buildGeminiTools(f.registry.list(ctx));
    assert.equal(tools.find(t=>t.name==="show_menu").parameters,undefined);
    assert.equal(tools.find(t=>t.name==="choose_option").parameters.properties.options.type,"ARRAY");
    const data=parts=>({candidates:[{finishReason:"STOP",content:{parts}}]});
    assert.deepEqual(parseGemini(data([{functionCall:{name:"show_menu",args:{}}}])),{call:{name:"show_menu",arguments:{}}});
    assert.deepEqual(parseGemini(data([{thought:true,text:"private"},{text:"oi"}])),{text:"oi"});
    assert.throws(()=>parseGemini(data([{functionCall:{name:"show_menu"}},{functionCall:{name:"bot_ping"}}])),{code:"multiple_tools"});
    assert.throws(()=>parseGemini({candidates:[{finishReason:"MAX_TOKENS"}]}));
});
