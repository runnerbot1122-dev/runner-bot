"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const sdk=require("@whiskeysockets/baileys");
const {prepareNativeTable,submitNativeTable}=require("../src/utils/aiNativeTableTransport");
const chat="10000000000@s.whatsapp.net",userJid="10000000001@s.whatsapp.net";
const input={title:"Informações do bot",headers:["Configuração","Valor"],rows:[["Estado","Online"],["Usuários",0],["Chatbot",false],["Literal","A | B, C; D"]]};
function decode(message){return sdk.proto.Message.decode(sdk.proto.Message.encode(message).finish()).botForwardedMessage.message.richResponseMessage;}
test("classic table preserves native heading, rows and cells through actual SDK serializer",()=>{
    const m=prepareNativeTable(input,{baileys:sdk,chat,userJid,variant:"classic"});
    const r=decode(m.message);
    assert.equal(r.submessages[0].tableMetadata.title,input.title);
    assert.deepEqual(r.submessages[0].tableMetadata.rows.map(x=>x.items),[input.headers,["Estado","Online"],["Usuários","0"],["Chatbot","Desativado"],["Literal","A | B, C; D"]]);
    assert.equal(r.submessages[0].tableMetadata.rows[0].isHeading,true);
});
test("unified native table preserves layout and literal values through actual SDK serializer",()=>{
    const m=prepareNativeTable(input,{baileys:sdk,chat,userJid,variant:"unified"});
    const rich=decode(m.message);
    assert.equal(rich.submessages?.length||0,0);
    const model=JSON.parse(Buffer.from(rich.unifiedResponse.data).toString("utf8"));
    assert.equal(model.sections[0].view_model.primitive.text,input.title);
    assert.deepEqual(model.sections[1].view_model.primitive.rows,[{is_header:true,cells:input.headers},{is_header:false,cells:["Estado","Online"]},{is_header:false,cells:["Usuários","0"]},{is_header:false,cells:["Chatbot","Desativado"]},{is_header:false,cells:["Literal","A | B, C; D"]}]);
    assert.equal(model.sections[1].view_model.primitive.__typename,"GenATableUXPrimitive");
    assert.ok(!rich.contextInfo?.forwardedAiBotMessageInfo);
});
test("handler-authorized owner can submit in private PN, LID or group; ordinary members cannot",async()=>{
    const calls=[],group="123456789-987654321@g.us",lid="20000000000@lid";
    const ctx={isOwner:true,isGroup:false,chat,sender:chat,message:{key:{remoteJid:chat,fromMe:false,id:"fixture"}},sock:{user:{id:userJid},relayMessage:async(...args)=>calls.push(args)}};
    const mapped={...ctx,chat:lid,message:{key:{remoteJid:lid,fromMe:false,id:"fixture-lid"}}};
    const grouped={...ctx,chat:group,isGroup:true,message:{key:{remoteJid:group,participant:lid,fromMe:false,id:"fixture-group"}}};
    for(const bad of [
        {...ctx,isOwner:false},{...ctx,isGroup:true},{...ctx,sender:"invalid"},
        {...ctx,message:{key:{remoteJid:chat,fromMe:true,id:"fixture"}}},
        {...mapped,isOwner:false},{...grouped,isOwner:false},{...grouped,isGroup:false},
        {...grouped,message:{key:{remoteJid:group,fromMe:false,id:"fixture"}}},
        {...grouped,message:{key:{remoteJid:chat,participant:lid,fromMe:false,id:"fixture"}}}
    ])await assert.rejects(submitNativeTable(bad,input,{variant:"classic",baileys:sdk}),/forbidden/);
    assert.equal(calls.length,0);
    for(const candidate of [ctx,mapped,grouped])for(const variant of ["classic","unified"]){
        assert.deepEqual(await submitNativeTable(candidate,input,{variant,baileys:sdk}),{status:"submitted_unverified",variant});
        const call=calls.at(-1);
        assert.equal(call[0],candidate.chat);
        assert.deepEqual(Object.keys(call[2]),["messageId"]);
        assert.ok(call[1].botForwardedMessage);
    }
    assert.equal(calls.length,6);
});
test("invalid inputs and unsupported context fail closed before relay",()=>{
    for(const variant of ["other","image"])assert.throws(()=>prepareNativeTable(input,{baileys:sdk,chat,userJid,variant}),/invalid_native_table_context/);
    assert.throws(()=>prepareNativeTable(input,{baileys:sdk,chat:"123@newsletter",userJid}),/invalid_native_table_context/);
    assert.throws(()=>prepareNativeTable({...input,rows:[["X",{}]]},{baileys:sdk,chat,userJid}),/invalid_table_cell/);
});
