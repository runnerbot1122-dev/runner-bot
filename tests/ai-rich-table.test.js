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
test("unvalidated native transport preserves readable table and never sends rich edits",async()=>{
    const f=fixture();
    assert.deepEqual(await sendRichTable(f.ctx,table,f.options),{format:"text"});
    assert.equal(f.sent.length,1);
    assert.equal(f.sent[0][0],chat);
    assert.match(f.sent[0][1].text,/Configuração \\| Valor/);
    assert.match(f.sent[0][1].text,/Usuários \\| 0/);
    assert.deepEqual(f.sent[0][2],{quoted:f.ctx.message});
    assert.equal(f.relayed.length,0);
    assert.deepEqual(f.logs,["native_transport_not_validated"]);
});
