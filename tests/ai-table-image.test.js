"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const sharp=require("sharp");
const {renderTableImage,sendTableImage}=require("../src/utils/aiTableImage");
const table={title:"Informações do bot",headers:["Configuração","Valor"],rows:[["Estado","Online"],["Usuários",0],["Chatbot",false],["Nome","Um nome comprido com caracteres acentuados e espaços"]]};
function fixture(){
    const sent=[],logs=[],ctx={chat:"333@s.whatsapp.net",message:{key:{id:"fixture"}},sock:{sendMessage:async(...args)=>{sent.push(args);}}};
    return {ctx,sent,logs,options:{log:code=>logs.push(code)}};
}
test("renders bounded PNG locally with deterministic dimensions",async()=>{
    const bytes=await renderTableImage(table);
    const meta=await sharp(bytes).metadata();
    assert.equal(meta.format,"png");
    assert.equal(meta.width,1080);
    assert.ok(meta.height>250&&meta.height<=4096);
    assert.ok(bytes.length<=2*1024*1024);
});
test("renders long Unicode values or rejects excessive layouts instead of truncating",async()=>{
    const bytes=await renderTableImage({...table,rows:[["Nome","á".repeat(100)]]});
    assert.ok((await sharp(bytes).metadata()).height>200);
    const headers=["A","B","C","D","E"],rows=Array.from({length:36},()=>Array.from({length:5},()=>"W".repeat(60)));
    await assert.rejects(renderTableImage({title:"Too tall",headers,rows}),/table_image_layout_limit/);
});
test("image delivery is one ordinary quoted message with readable caption",async()=>{
    const f=fixture(),image=await renderTableImage(table);
    const r=await sendTableImage(f.ctx,table,{...f.options,render:async()=>image});
    assert.deepEqual(r,{format:"image"});
    assert.equal(f.sent.length,1);
    assert.equal(f.sent[0][0],f.ctx.chat);
    assert.equal(f.sent[0][1].image,image);
    assert.ok(f.sent[0][1].caption.includes("Usuários | 0"));
    assert.deepEqual(f.sent[0][2],{quoted:f.ctx.message});
});
test("render failure falls back once; network failure is not retried",async()=>{
    const f=fixture();
    assert.deepEqual(await sendTableImage(f.ctx,table,{...f.options,render:async()=>{throw Error("fixture");}}),{format:"text"});
    assert.equal(f.sent.length,1);
    assert.ok(f.sent[0][1].text.includes("Usuários | 0"));
    assert.deepEqual(f.logs,["table_image_render_failed"]);
    let calls=0;
    f.ctx.sock.sendMessage=async()=>{calls++;throw Error("uncertain");};
    await assert.rejects(sendTableImage(f.ctx,table,{...f.options,render:async()=>Buffer.from("fixture")}),/uncertain/);
    assert.equal(calls,1);
});
