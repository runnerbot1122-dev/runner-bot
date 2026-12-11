"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {proto,generateWAMessageFromContent}=require("@whiskeysockets/baileys");
const {validateTable,buildTable,verifyTable,textFallback,sendRichTable}=require("../src/utils/aiRichTable");
const table={title:"Informações do bot",headers:["Configuração","Valor"],rows:[["Nome","Bot de teste"],["Usuários",0],["Chatbot",true]]};
const chat="333@s.whatsapp.net";
function fixture(){
    const sent=[],relayed=[],logs=[];
    const ctx={chat,message:{key:{id:"incoming",remoteJid:chat,fromMe:false}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...args)=>{sent.push(args);return {key:{id:"own-initial",remoteJid:chat,fromMe:true}};},relayMessage:async(...args)=>relayed.push(args)}};
    return {ctx,sent,relayed,logs,options:{baileys:{proto,generateWAMessageFromContent},log:code=>logs.push(code)}};
}
test("native table protobuf preserves title, heading, and string cells including zero and false",()=>{
    const data={...table,rows:[...table.rows,["Desativado",false]]};
    const decoded=verifyTable(buildTable(data),data,proto.Message);
    const rows=decoded.richResponseMessage.submessages[1].tableMetadata.rows;
    assert.equal(rows.length,5);
    assert.equal(rows[0].isHeading,true);
    assert.deepEqual(rows[0].items,table.headers);
    assert.deepEqual(rows[2].items,["Usuários","0"]);
    assert.deepEqual(rows[3].items,["Chatbot","Ativado"]);
    assert.deepEqual(rows[4].items,["Desativado","Desativado"]);
});
test("table validation rejects unsupported data, excess rows, dimensions and payloads",()=>{
    for(const input of [
        {...table,chat:"444@s.whatsapp.net"},
        {...table,headers:["A"]},
        {...table,rows:[]},
        {...table,rows:[["A"]]},
        {...table,rows:[["A",{value:"B"}]]},
        {...table,rows:[["A",Infinity]]},
        {...table,rows:[["A","x".repeat(241)]]},
        {...table,rows:[["A","x\nb"]]},
        {...table,rows:Array(37).fill(["A","B"])},
        {...table,headers:["A","B","C","D","E"],rows:Array(36).fill(Array(5).fill("x".repeat(200)))}
    ])assert.throws(()=>validateTable(input));
    assert.match(textFallback(table),/Usuários \| 0/);
});
test("native edit targets only the freshly sent own message and survives the real codec",async()=>{
    const f=fixture();
    assert.deepEqual(await sendRichTable(f.ctx,table,f.options),{format:"native_edit_sent"});
    assert.equal(f.sent.length,1);
    assert.equal(f.relayed.length,1);
    const [destination,message,options]=f.relayed[0];
    assert.equal(destination,chat);
    assert.equal(options.additionalAttributes.edit,"1");
    assert.notEqual(options.messageId,"own-initial");
    const p=message.protocolMessage;
    assert.equal(p.type,14);assert.equal(p.key.id,"own-initial");assert.equal(p.key.fromMe,true);assert.equal(p.key.remoteJid,chat);
    assert.ok(p.editedMessage.richResponseMessage);
    verifyTable(p.editedMessage,table,proto.Message);
});
test("missing own key, invalid codec and uncertain relay retain readable fallback without duplicate send",async()=>{
    for(const scenario of ["foreign","codec","relay"]){
        const f=fixture();
        if(scenario==="foreign")f.ctx.sock.sendMessage=async(...args)=>{f.sent.push(args);return {key:{id:"foreign",remoteJid:chat,fromMe:false}};};
        if(scenario==="codec")f.options.baileys={proto:{Message:{}},generateWAMessageFromContent};
        if(scenario==="relay")f.ctx.sock.relayMessage=async(...args)=>{f.relayed.push(args);throw Error("fixture secret");};
        assert.deepEqual(await sendRichTable(f.ctx,table,f.options),{format:"text"});
        assert.equal(f.sent.length,1);assert.match(f.sent[0][1].text,/Configuração \| Valor/);
        assert.equal(f.relayed.length,scenario==="relay"?1:0);
        assert.ok(!JSON.stringify(f.logs).includes("fixture secret"));
    }
});
