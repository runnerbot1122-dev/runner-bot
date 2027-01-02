"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {normalizeCommandArguments}=require("../src/core/commandRunner");
const ctx={chat:"123@g.us",sender:"123@s.whatsapp.net",prefix:"7",sock:{},isGroup:true,isOwner:true,sessionId:"bot",message:{key:{id:"message",fromMe:false}},args:[]};
const command={category:"member",execute(){}};
function fixture(){
    const calls=[];
    const loader=new Map([["menu",{category:"menu",execute(){}}],["dado",command],["sorte",command],["ping",command],["eval",{category:"owner",execute(){}}]]);
    const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return {status:"completed"};}});
    return {loader,registry,calls};
}
test("registry only advertises reviewed existing member commands to verified owner",()=>{
    const {registry,loader}=fixture();
    assert.deepEqual(registry.list(ctx).map(x=>x.name),["show_menu","roll_dice","choose_option","bot_ping"]);
    assert.deepEqual(registry.list({...ctx,isOwner:false,isAdmin:true}),[]);
    loader.delete("dado");loader.delete("menu");loader.set("ping",{category:"owner",execute(){}});
    assert.deepEqual(registry.list(ctx).map(x=>x.name),["choose_option"]);
    const list=registry.list(ctx);list[0].parameters.required.length=0;
    assert.deepEqual(registry.list(ctx)[0].parameters.required,["options"]);
});
test("dispatch maps valid tool to trusted command runner without mutating input context",async()=>{
    const {registry,calls}=fixture();
    const request={name:"choose_option",arguments:{options:["  on ","duas palavras"]}};
    assert.deepEqual(await registry.execute(ctx,request),{tool:"choose_option",status:"completed"});
    assert.equal(calls.length,1);
    assert.equal(calls[0].command,"sorte");
    assert.deepEqual(calls[0].args,["on","duas palavras"]);
    assert.equal(calls[0].chat,ctx.chat);assert.equal(calls[0].sender,ctx.sender);
    assert.equal(calls[0].sock,ctx.sock);assert.equal(calls[0].message,ctx.message);
    assert.equal(calls[0].aiToolCall,true);assert.deepEqual(ctx.args,[]);
});
test("model cannot inject identity, destination, arbitrary commands or invalid arguments",async()=>{
    const {registry,calls}=fixture();
    for(const request of [
        {name:"eval",arguments:{}},{name:"__proto__",arguments:{}},
        {name:"roll_dice",arguments:{chat:"other"}},
        {name:"roll_dice",arguments:{},isOwner:true},
        {name:"choose_option",arguments:{options:["only one"]}},
        {name:"choose_option",arguments:{options:["ok","x".repeat(81)]}},
        {name:"choose_option",arguments:{options:["ok","bad\nvalue"]}},
        {name:"choose_option",arguments:{options:["ok","   "]}},
        {name:"choose_option",arguments:{options:["a","b"],sender:"fake"}},
        {name:"bot_ping",arguments:[]}
    ])await assert.rejects(registry.execute(ctx,request));
    await assert.rejects(registry.execute({...ctx,isOwner:false,isAdmin:true},{name:"bot_ping",arguments:{}}),{code:"forbidden"});
    await assert.rejects(registry.execute({...ctx,message:{key:{id:"x",fromMe:true}}},{name:"bot_ping",arguments:{}}),{code:"invalid_context"});
    assert.equal(calls.length,0);
});
test("unknown command runner result never claims execution succeeded",async()=>{
    const registry=createRegistry({loader:new Map([["ping",command]]),runCommand:async()=>undefined});
    assert.deepEqual(await registry.execute(ctx,{name:"bot_ping",arguments:{}}),{tool:"bot_ping",status:"unconfirmed"});
});
test("real loader exposes reviewed commands and legacy translation preserves AI controls",()=>{
    const {getRegistry}=require("../src/utils/aiCommandRegistry");
    assert.deepEqual(getRegistry().list(ctx).map(x=>x.name),["show_ai_menu","show_menu","roll_dice","choose_option","flip_coin","random_joke","random_phrase","color_palette","bar_chart","style_text","calculate","generate_qr","random_advice","motivation","multiplication_table","make_nickname","show_download_menu","show_games_menu","show_utilities_menu","show_image_effects_menu","query_weather","translate_text","show_main_menu","show_owner_menu","show_admin_menu","show_reference_menu","speak_text","lookup_ddd","lookup_encyclopedia","calculate_age","search_movies","latest_news","make_text_sticker","movie_details","create_poll","current_group_info","ai_mode_status","bot_ping"]);
    for(const command of ["chatbot","modoia","memoriaia","ia","gpt"]){
        const c={command,args:["off"]};normalizeCommandArguments(c);assert.deepEqual(c.args,["off"]);
    }
    const tool={command:"sorte",args:["on","off"],aiToolCall:true};normalizeCommandArguments(tool);assert.deepEqual(tool.args,["on","off"]);
    const legacy={command:"antispam",args:["on"]};normalizeCommandArguments(legacy);assert.deepEqual(legacy.args,["1"]);
});

test("native poll, group summary and AI status tools use the original command runner and chat",async()=>{
 const calls=[];
 const registry=createRegistry({loader:new Map([["enquete",{category:"member",execute(){}}],["infogrupo",{category:"admin",execute(){}}],["statusia",{category:"ia",execute(){}}]]),runCommand:async c=>{calls.push(c);return {status:"completed"};}});
 const c={...ctx,text:"Crie uma enquete: Café ou chá? | Café | Chá"};
 const request={name:"create_poll",arguments:{question:"Café ou chá?",options:["Café","Chá"]}};
 assert.equal((await registry.execute(c,request)).status,"completed");
 assert.deepEqual(calls[0].args,["Café ou chá? | Café | Chá"]);assert.equal(calls[0].chat,ctx.chat);
 await assert.rejects(registry.execute(c,{name:"create_poll",arguments:{question:"Café ou chá?",options:["Café","Outra"]}}));
 await assert.rejects(registry.execute(c,{name:"create_poll",arguments:{question:"Café ou chá?",options:["Café","Café"]}}));
 assert.equal(registry.list({...c,isGroup:false}).some(x=>x.name==="current_group_info"),false);
 assert.equal((await registry.execute(c,{name:"current_group_info",arguments:{}})).status,"completed");
 assert.equal((await registry.execute(c,{name:"ai_mode_status",arguments:{}})).status,"completed");
 assert.deepEqual(calls.map(x=>x.command),["enquete","infogrupo","statusia"]);
});
