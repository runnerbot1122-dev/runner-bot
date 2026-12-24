"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const sdk=require("@whiskeysockets/baileys");
const {buildNativeTableCandidate}=require("../src/utils/aiRichTable");
const input={title:"Informações",headers:["Configuração","Valor"],rows:[["Online","Sim"],["Total",0]]};
const modern=Boolean(sdk.proto.Message.decode(sdk.proto.Message.encode(sdk.proto.Message.fromObject({botForwardedMessage:{message:{conversation:"fixture"}}})).finish()).botForwardedMessage);
test("native table candidate fails closed with legacy codec or preserves exact table with modern codec",()=>{
    if(!modern){
        assert.throws(()=>buildNativeTableCandidate(input,sdk.proto.Message),/native_table_codec_unavailable/);
        return;
    }
    const content=buildNativeTableCandidate(input,sdk.proto.Message);
    const message=sdk.generateWAMessageFromContent("10000000000@s.whatsapp.net",content,{userJid:"10000000001@s.whatsapp.net",messageId:"offline-native-table"});
    const bytes=Buffer.from(sdk.encodeWAMessage(message.message));
    const padding=bytes.at(-1);
    assert.ok(padding>=1&&padding<=16&&bytes.subarray(-padding).every(x=>x===padding));
    const table=sdk.proto.Message.decode(bytes.subarray(0,-padding)).botForwardedMessage.message.richResponseMessage.submessages[0].tableMetadata;
    assert.equal(table.title,input.title);
    assert.deepEqual(table.rows.map(r=>r.items),[input.headers,["Online","Sim"],["Total","0"]]);
    assert.equal(table.rows[0].isHeading,true);
    assert.equal(Boolean(table.rows[1].isHeading),false);
});
test("candidate never accepts arbitrary destination or unsupported cells",()=>{
    assert.throws(()=>buildNativeTableCandidate({...input,chat:"123@g.us"},sdk.proto.Message),/invalid_table/);
    assert.throws(()=>buildNativeTableCandidate({...input,rows:[["A",{}]]},sdk.proto.Message),/invalid_table_cell/);
});
