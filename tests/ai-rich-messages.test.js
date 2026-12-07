"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const lib=require("@whiskeysockets/baileys");
const {table,plain,buildNative,sendTable,reportTable}=require("../src/utils/aiRichMessages");
const {commandHelp}=require("../src/utils/aiCommandHelp");
const {createLookup}=require("../src/commands/owner/npminfo");
const chat="123@s.whatsapp.net";
const base={chat,sender:chat,isOwner:true,isGroup:false,prefix:"7",message:{key:{id:"1",remoteJid:chat,fromMe:false}}};
const example=()=>table("Ajuda",["Item","Detalhe"],[["Uso","7ping"],["Categoria","member"]]);
test("installed Baileys encodes and decodes real native table structure",()=>{
    const msg=buildNative(example(),lib.proto);
    assert.equal(msg.richResponseMessage.submessages[1].messageType,4);
    assert.deepEqual(msg.richResponseMessage.submessages[1].tableMetadata.rows.map(r=>r.items),[["Item","Detalhe"],["Uso","7ping"],["Categoria","member"]]);
});
test("native opt-in, private owner, fixed destination and no duplicate fallback after relay",async()=>{
    const replies=[],relays=[];
    const ctx={...base,reply:async text=>replies.push(text),sock:{user:{id:"456@s.whatsapp.net"},relayMessage:async(...args)=>relays.push(args)}};
    assert.equal(await sendTable(ctx,example(),{enabled:false}),"plain");
    assert.equal(await sendTable({...ctx,isOwner:false},example(),{enabled:true}),"plain");
    assert.equal(await sendTable(ctx,example(),{enabled:true,baileys:lib}),"native_submitted");
    assert.equal(relays.length,1);assert.equal(relays[0][0],chat);assert.ok(relays[0][1].richResponseMessage);
    assert.equal(replies.length,2);
    assert.equal(await sendTable(ctx,example(),{enabled:true,baileys:{}}),"plain");
    await assert.rejects(sendTable({...ctx,sock:{...ctx.sock,relayMessage:async()=>{throw Error("uncertain");}}},example(),{enabled:true,baileys:lib}),/uncertain/);
    assert.equal(replies.length,3);
});
test("bounded structure and text fallback preserve actual data",()=>{
    assert.match(plain(example()),/Uso/);
    assert.throws(()=>table("x",["a","b"],[["one"]]));
    assert.throws(()=>table("x",["a","b"],Array.from({length:13},()=>["a","b"])));
    assert.throws(()=>table("x",["a","b"],[["a","x".repeat(301)]]));
    assert.deepEqual(reportTable("Status",["RSS: 10 MiB","Nota"]).rows,[["RSS","10 MiB"],["Nota 2","Nota"]]);
});
test("command help retains actual loaded description and reviewed permissions",async()=>{
    const replies=[];
    const loader=new Map([["antilink",{category:"admin",description:"Controle anti-link"}],["devhost",{category:"owner",description:"Privado"}]]);
    const ctx={...base,isOwner:false,reply:async text=>replies.push(text)};
    await commandHelp(ctx,"antilink",loader);
    assert.match(replies[0],/Controle anti-link/);assert.match(replies[0],/7antilink 1\|0/);
    await commandHelp(ctx,"devhost",loader);assert.match(replies[1],/indisponível/);
});
test("npm lookup uses fixed registry and only bounded metadata; no install",async()=>{
    const calls=[];
    const lookup=createLookup(async(url,opts)=>{calls.push(url);assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");return new Response(JSON.stringify({name:"plogme",version:"2.2.20",description:"Fixture",dependencies:{a:"1"},scripts:{install:"untrusted"}}));});
    const result=await lookup("plogme");assert.match(plain(result),/2.2.20/);assert.doesNotMatch(plain(result),/untrusted/);
    await assert.rejects(lookup("../x"));assert.equal(calls.length,1);
    assert.equal(calls[0],"https://registry.npmjs.org/plogme/latest");
});
