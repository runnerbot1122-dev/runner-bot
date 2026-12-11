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
test("only authenticated private owner can submit one native relay, no edit or fallback",async(t)=>{
    const config=require("../src/config/config");
    const saved=config.owners;config.owners=[chat];t.after(()=>{config.owners=saved;});
    const calls=[];
    const ctx={isOwner:true,isGroup:false,chat,sender:chat,message:{key:{remoteJid:chat,fromMe:false,id:"fixture"}},sock:{user:{id:userJid},relayMessage:async(...args)=>calls.push(args)}};
    for(const bad of [{...ctx,isOwner:false},{...ctx,isGroup:true},{...ctx,sender:userJid},{...ctx,message:{key:{remoteJid:chat,fromMe:true}}}]){
        await assert.rejects(submitNativeTable(bad,input,{variant:"classic",baileys:sdk}),/forbidden/);
    }
    assert.equal(calls.length,0);
    assert.deepEqual(await submitNativeTable(ctx,input,{variant:"unified",baileys:sdk}),{status:"submitted_unverified",variant:"unified"});
    assert.equal(calls.length,1);
    assert.equal(calls[0][0],chat);
    assert.deepEqual(Object.keys(calls[0][2]),["messageId"]);
    assert.ok(calls[0][1].botForwardedMessage);
    const lid="20000000000@lid";
    const mapped={...ctx,chat:lid,message:{key:{remoteJid:lid,fromMe:false,id:"fixture-lid"}},sock:{...ctx.sock,signalRepository:{lidMapping:{getPNForLID:async()=>chat,getLIDForPN:async(pn,options)=>{assert.equal(pn,chat);assert.equal(options.useUSync,false);return lid;}}}}};
    await submitNativeTable(mapped,input,{variant:"classic",baileys:sdk});
    assert.equal(calls.length,2);assert.equal(calls[1][0],lid);
    for(const mapping of [undefined,{getPNForLID:async()=>userJid,getLIDForPN:async()=>lid},{getPNForLID:async()=>chat,getLIDForPN:async()=>"20000000001@lid"}]){
        await assert.rejects(submitNativeTable({...mapped,sock:{...mapped.sock,signalRepository:{lidMapping:mapping}}},input,{variant:"unified",baileys:sdk}),/forbidden/);
    }
    assert.equal(calls.length,2);
});
test("invalid inputs and unsupported context fail closed before relay",()=>{
    for(const variant of ["other","image"])assert.throws(()=>prepareNativeTable(input,{baileys:sdk,chat,userJid,variant}),/invalid_native_table_context/);
    assert.throws(()=>prepareNativeTable(input,{baileys:sdk,chat:"123@g.us",userJid}),/invalid_native_table_context/);
    assert.throws(()=>prepareNativeTable({...input,rows:[["X",{}]]},{baileys:sdk,chat,userJid}),/invalid_table_cell/);
});
