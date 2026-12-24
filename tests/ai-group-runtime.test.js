"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {allowedOwnerChat}=require("../src/utils/aiOwnerChatAccess");
const {allowed:privateAllowed}=require("../src/utils/aiDeveloperInspector");
const {createBridge}=require("../src/utils/aiWhatsAppBridge");
const {createConsole}=require("../src/utils/aiDeveloperConsole");
const {createFileManager}=require("../src/utils/aiFileManager");
const {createShellConsole}=require("../src/utils/aiShellConsole");
const {table,sendTable}=require("../src/utils/aiRichMessages");
const chat="123456789-123456789@g.us",sender="12345678901@s.whatsapp.net";
const ctx={chat,sender,sessionId:"test",isOwner:true,isGroup:true,message:{key:{id:"a",remoteJid:chat,participant:sender,fromMe:false}}};
function fresh(text,changes={}){return {...ctx,text,message:{key:{...ctx.message.key,id:"b"}},...changes};}
test("trusted group owner context requires matching group and participant",()=>{
    assert.equal(allowedOwnerChat(ctx),true);assert.equal(privateAllowed(ctx),false);
    const alt={...ctx,message:{key:{...ctx.message.key,participant:"987654321@lid",participantAlt:sender}}};
    assert.equal(allowedOwnerChat(alt),true);
    for(const c of [{...ctx,isOwner:false,isAdmin:true},{...ctx,chat:"999@g.us"},{...ctx,sender:"999@s.whatsapp.net"},{...ctx,message:{key:{...ctx.message.key,participant:undefined}}},{...ctx,message:{key:{...ctx.message.key,fromMe:true}}}])assert.equal(allowedOwnerChat(c),false);
});
test("group polls and messages submit only to the confirmed originating group",async()=>{
    const b=createBridge({enabled:true}),calls=[];
    const sock={sendMessage:async(...args)=>{calls.push(args);return {key:{id:"sent",remoteJid:chat}};}};
    const p=b.propose(ctx,{operation:"create_poll",arguments:{name:"Release?",values:["Stable","Beta"],selectableCount:1}});
    const text="confirmar envio "+p.id;
    const other="999@g.us";
    await assert.rejects(b.confirm(fresh(text,{sock,chat:other,message:{key:{...ctx.message.key,id:"b",remoteJid:other}}}),p.id),/invalid_confirmation/);
    await assert.rejects(b.confirm(fresh(text,{sock,isOwner:false,isAdmin:true}),p.id),/forbidden/);
    assert.deepEqual(await b.confirm(fresh(text,{sock}),p.id),{operation:"create_poll",status:"submitted"});
    assert.deepEqual(calls,[[chat,{poll:{name:"Release?",values:["Stable","Beta"],selectableCount:1}}]]);
    await assert.rejects(b.confirm(fresh(text,{sock}),p.id),/invalid_confirmation/);
    const otherBridge=createBridge({enabled:true}),q=otherBridge.propose(ctx,{operation:"send_text",arguments:{text:"Teste"}});
    assert.equal((await otherBridge.confirm(fresh("confirmar envio "+q.id,{sock}),q.id)).status,"submitted");
    assert.deepEqual(calls[1],[chat,{text:"Teste"}]);
});
test("JavaScript and opt-in Python proposals stay scoped to group owner and session",()=>{
    for(const [prefix,language] of [["$","javascript"],["~","python"]]){
        const c=createConsole({enablePython:true});
        const p=c.propose({...ctx,text:prefix+" 1+1"});
        assert.throws(()=>c.confirm(fresh("confirmar "+p.id,{sessionId:"other"}),p.id),/invalid_confirmation/);
        assert.throws(()=>c.confirm(fresh("confirmar "+p.id,{isOwner:false}),p.id),/forbidden/);
        assert.equal(c.confirm(fresh("confirmar "+p.id),p.id).language,language);
    }
});
test("group draft terminal cannot attach private workspace or import private sources",async()=>{
    const privateChat="12345678901@s.whatsapp.net";
    const priv={...ctx,chat:privateChat,isGroup:false,message:{key:{id:"a",remoteJid:privateChat,fromMe:false}}};
    const m=await createFileManager(ctx),p=await createFileManager(priv);
    try{
        assert.throws(()=>createShellConsole(ctx,{manager:p}),/forbidden/);
        assert.throws(()=>createShellConsole({...ctx,sessionId:"other"},{manager:m}),/forbidden/);
        await assert.rejects(m.importReviewed("ping"),/private_source_only/);
        const file="src/commands/member/example.js";
        await m.create(file,"module.exports=42;");
        const s=createShellConsole(ctx,{manager:m});
        assert.equal((await s.execute(fresh("\\ cat "+file))).output,"module.exports=42;");
        assert.equal((await s.execute(fresh("\\ check "+file))).status,"passed");
        await assert.rejects(s.execute(fresh("\\ ls",{isOwner:false})),/forbidden/);
    }finally{await m.close();await p.close();}
});
test("group tables require explicit public-content designation before even fallback",async()=>{
    const replies=[],relays=[];
    const g={...ctx,reply:async text=>replies.push(text),sock:{user:{id:"456@s.whatsapp.net"},relayMessage:async(...args)=>relays.push(args)}};
    const t=table("Example",["A","B"],[["1","2"]]);
    await assert.rejects(sendTable(g,t,{enabled:false}),/private_table_only/);
    await assert.rejects(sendTable({...g,isOwner:false},t,{enabled:false,groupSafe:true}),/private_table_only/);
    assert.equal(await sendTable(g,t,{enabled:false,groupSafe:true}),"plain");
    assert.equal(replies.length,1);
    assert.equal(await sendTable(g,t,{enabled:true,groupSafe:true,baileys:require("@whiskeysockets/baileys")}),"native_submitted");
    assert.equal(relays[0][0],chat);
});

test("ordinary members retain public command help in groups",async()=>{
    const {commandHelp}=require("../src/utils/aiCommandHelp");
    const replies=[];
    await commandHelp({...ctx,isOwner:false,prefix:"7",reply:async text=>replies.push(text)},"ping",new Map([["ping",{category:"member",description:"Teste"}]]));
    assert.match(replies[0],/7ping/);
});

test("group owner can explicitly enable direct isolated JS, Python and native delivery without confirmation",async()=>{
    const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
    let clock=Date.parse("2026-12-09T18:00:00Z"),seq=0;
    const calls=[],drafts=[];
    const sock={sendMessage:async(jid,content)=>{calls.push([jid,content]);return {key:{id:"sent",remoteJid:jid}};}};
    const r=createConsoleRouter({enabled:true,enableBridge:true,directGroupRuntime:true,directGroupDelivery:true,now:()=>clock,runDraft:async draft=>{drafts.push(draft);return {status:"passed",exitCode:0,output:"42"};}});
    const make=(text,extra={})=>({...ctx,prefix:"7",sock,text,message:{key:{...ctx.message.key,id:"event-"+(++seq)}},...extra});
    await r.handle(make("7console js on"));
    await r.handle(make("7console py on"));
    await r.handle(make("7console wa on"));
    await r.handle(make("$ console.log(42)"));
    await r.handle(make("~ print(42)"));
    assert.equal(drafts.length,2);
    assert.deepEqual(drafts.map(d=>d.language),["javascript","python"]);
    const m=make("$const msg=await sock.sendMessage(m.chat,{text:'Group test'})");
    assert.match((await r.handle(m)).text,/Envio submetido/);
    assert.deepEqual(await r.handle(m),{handled:true});
    assert.deepEqual(calls,[[chat,{text:"Group test"}]]);
    assert.deepEqual(await r.handle(make("$ console.log(42)",{isOwner:false,isAdmin:true})),{handled:false});
    const other="999@g.us";
    assert.deepEqual(await r.handle(make("$ console.log(42)",{chat:other,message:{key:{...ctx.message.key,remoteJid:other,id:"other"}}})),{handled:false});
    assert.equal(drafts.length,2);
    clock+=60001;
    assert.match((await r.handle(make("$const msg=await sock.sendMessage(m.chat,{poll:{name:'Teste',values:['A','B'],selectableCount:1}})"))).text,/Envio submetido/);
    assert.equal(calls.length,2);
    assert.equal(calls[1][0],chat);
    await r.handle(make("7console close"));
});
test("group direct bridge rejects disabled opt-in, nonowners and mismatched participant",async()=>{
    const request={operation:"send_text",arguments:{text:"test"}};
    const sock={sendMessage:async()=>{throw Error("unexpected_send");}};
    const off=createBridge({enabled:true}),on=createBridge({enabled:true,directGroupDelivery:true});
    await assert.rejects(off.sendDirect({...ctx,sock},request),/direct_delivery_forbidden/);
    await assert.rejects(on.sendDirect({...ctx,sock,isOwner:false},request),/forbidden/);
    await assert.rejects(on.sendDirect({...ctx,sock,sender:"999@s.whatsapp.net",message:{key:{...ctx.message.key,participantAlt:"999@s.whatsapp.net"}}},request),/direct_delivery_forbidden/);
});
