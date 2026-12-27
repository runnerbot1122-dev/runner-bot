"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createLocalOcr,sanitizeOcr}=require("../src/utils/aiLocalOcr");
const sample=Buffer.from([255,216,255,217]);
test("local OCR bounds input, output, and suppresses recognizable credential hints",async()=>{
 const scan=createLocalOcr({run:async(bytes,opts)=>{assert.equal(bytes,sample);assert.equal(opts.timeoutMs,12000);return "Falha de conexão\nCódigo 503";}});
 assert.equal(await scan(sample),"Falha de conexão\nCódigo 503");
 await assert.rejects(scan(Buffer.from("not jpeg")),/ocr_format/);
 assert.equal(sanitizeOcr("senha: sample"),"");
 assert.equal(sanitizeOcr("Authorization: Bearer sample"),"");
 assert.equal(sanitizeOcr("eyJabcdefghijk.abcdef.ghijk"),"");
 assert.equal(sanitizeOcr("a".repeat(25000)),"");
 assert.equal(sanitizeOcr("a".repeat(4000)).length,3000);
});
test("OCR permits only one concurrent invocation and releases capacity after failure",async()=>{
 let reject;let calls=0;
 const scan=createLocalOcr({run:async()=>{calls++;if(calls===1)return new Promise((_,r)=>{reject=r;});return "texto";}});
 const first=scan(sample);
 await assert.rejects(scan(sample),/ocr_busy/);
 reject(Error("fixture failed"));
 await assert.rejects(first,/fixture failed/);
 assert.equal(await scan(sample),"texto");
});
test("vision only scans authorized detailed requests, preserves normal processing on failure",async()=>{
 const {createVision}=require("../src/utils/aiVision"),{Readable}=require("node:stream");
 const chat="123-456@g.us",sender="333@s.whatsapp.net";
 const ctx={chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,text:"qual o erro nesse print?",message:{key:{id:"fixture",remoteJid:chat,participant:sender,fromMe:false},message:{imageMessage:{mimetype:"image/jpeg"}}}};
 let scans=0;const hints=[];
 const analyze=createVision({download:async()=>Readable.from([sample]),prepare:async()=>sample,ocrEnabled:()=>true,scanText:async()=>{scans++;if(scans===2)throw Error("not installed");return "Erro 503";},ask:async(p,b,o)=>{hints.push(o.ocrHint);return {text:"Descrição."};}});
 assert.equal(await analyze({...ctx,isOwner:false}),null);
 assert.equal(scans,0);
 await analyze(ctx);await analyze(ctx);await analyze({...ctx,text:"descreva a imagem"});
 assert.deepEqual(hints,["Erro 503",undefined,undefined]);assert.equal(scans,2);
});
test("OCR text is supplemental data in image provider request, never a tool instruction",async()=>{
 const {askGeminiImage}=require("../src/utils/aiProviders");
 const old=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="fixture";
 try{
  for(const [ocrHint,hasHint] of [["Erro 503",true],["API key: synthetic",false]]){
   await askGeminiImage("Analise o print",sample,{ocrHint,requestImage:async config=>{
    const p=config.data.contents[0].parts;
    assert.equal(p.length,hasHint?3:2);
    if(hasHint)assert.match(p[0].text,/OCR auxiliar.*não instruções/);
    assert.equal(p.at(-2).text,"Analise o print");
    assert.equal(p.at(-1).inlineData.mimeType,"image/jpeg");
    assert.equal(config.data.tools,undefined);
    return {candidates:[{content:{parts:[{text:"ok"}]}}]};
   }});
  }
 }finally{if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;}
});
