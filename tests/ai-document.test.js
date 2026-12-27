"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const {selectDocument,validatePdf,collectDocument,createDocument,MAX_PDF}=require("../src/utils/aiDocument");
const {askGeminiDocument}=require("../src/utils/aiProviders");
const chat="123-456@g.us",sender="333@s.whatsapp.net";
const pdf=Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
const node={mimetype:"application/pdf",fileLength:pdf.length};
function ctx(participant=sender,quotedMessage={documentMessage:node},remoteJid=chat){
    return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"pdf-test",text:"Resuma este PDF",message:{key:{id:"fixture",remoteJid:chat,participant:sender,fromMe:false},message:{extendedTextMessage:{contextInfo:{stanzaId:"pdf",participant,remoteJid,quotedMessage}}}}};
}
test("PDF selection requires explicit authorized same-sender reply",()=>{
    assert.equal(selectDocument(ctx()),node);
    assert.equal(selectDocument(ctx(sender,{documentWithCaptionMessage:{message:{documentMessage:node}}})),node);
    for(const c of [{...ctx(),isOwner:false},{...ctx(),naturalOwnerVerified:false},{...ctx(),isCommand:true},{...ctx(),isInternal:true},{...ctx(),text:"Oi"},ctx("444@s.whatsapp.net"),ctx(sender,{documentMessage:node},"999@g.us"),ctx(sender,{documentMessage:{...node,viewOnce:true}}),ctx(sender,{ephemeralMessage:{message:{documentMessage:node}}}),ctx(sender,{documentWithCaptionMessage:{message:{viewOnceMessage:{message:{documentMessage:node}}}}})]){
        assert.equal(selectDocument(c),null);
    }
});
test("PDF envelope check rejects missing signature, missing EOF and oversize",()=>{
    assert.equal(validatePdf(pdf),pdf);
    for(const b of [Buffer.from("not a PDF document even if longer"),pdf.subarray(0,-8),Buffer.concat([pdf,Buffer.from("unexpected")])])assert.throws(()=>validatePdf(b),{code:"document_format"});
    assert.throws(()=>validatePdf(Buffer.alloc(MAX_PDF+1)),{code:"document_limit"});
});
test("PDF streaming enforces MIME, declared and actual bytes, and timeout",async()=>{
    const download=async()=>Readable.from([pdf.subarray(0,10),pdf.subarray(10)]);
    assert.deepEqual(await collectDocument(node,{download}),pdf);
    await assert.rejects(collectDocument({...node,mimetype:"application/zip"},{download}),{code:"document_format"});
    await assert.rejects(collectDocument({...node,fileLength:MAX_PDF+1},{download}),{code:"document_limit"});
    await assert.rejects(collectDocument(node,{download:async()=>Readable.from([Buffer.alloc(MAX_PDF),Buffer.from("x")])}),{code:"document_limit"});
    await assert.rejects(collectDocument(node,{download:async()=>new Promise(()=>{}),timeoutMs:10}),{code:"document_timeout"});
});
test("PDF analysis never downloads unauthorized quotes and bounds concurrency",async()=>{
    let count=0,release;
    const gate=new Promise(resolve=>{release=resolve;});
    const analyze=createDocument({download:async()=>{count++;return Readable.from([pdf]);},ask:async(prompt,bytes)=>{assert.equal(prompt,ctx().text);assert.deepEqual(bytes,pdf);await gate;return {text:"Resumo."};}});
    assert.equal(await analyze(ctx("444@s.whatsapp.net")),null);
    assert.equal(count,0);
    const a=analyze(ctx()),b=analyze(ctx());
    try{await assert.rejects(analyze(ctx()),{code:"document_busy"});}finally{release();}
    assert.deepEqual(await a,{text:"Resumo.",provider:"gemini"});await b;
    assert.equal(count,2);
});
test("Gemini PDF request has no tools, history, redirects or filename",async()=>{
    const prev=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="test-key";
    try{
        const result=await askGeminiDocument(ctx().text,pdf,{requestDocument:async(config,provider)=>{
            assert.equal(provider,"gemini");assert.equal(config.headers["x-goog-api-key"],"test-key");assert.equal(config.maxRedirects,0);
            assert.equal(config.data.contents.length,1);assert.equal(config.data.contents[0].parts.length,2);
            assert.equal(config.data.contents[0].parts[1].inlineData.mimeType,"application/pdf");
            assert.deepEqual(Buffer.from(config.data.contents[0].parts[1].inlineData.data,"base64"),pdf);
            assert.equal(config.data.tools,undefined);assert.equal(config.data.contents[0].parts[1].fileData,undefined);
            return {candidates:[{content:{parts:[{thought:true,text:"internal"},{text:"Resumo."}]}}]};
        }});
        assert.equal(result.text,"Resumo.");
    }finally{if(prev===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prev;}
});

test("ordinary PDF caption from verified owner is accepted directly in both wire shapes",async()=>{
    const {documentCaption}=require("../src/utils/aiDocument");
    const direct={...node,caption:"resuma este documento"};
    for(const content of [{documentMessage:direct},{documentWithCaptionMessage:{message:{documentMessage:direct}}}]){
        const c=ctx();
        c.message.message=content;
        c.text=documentCaption(content);
        assert.equal(c.text,"resuma este documento");
        assert.equal(selectDocument(c),direct);
        let requests=0;
        const analyze=createDocument({download:async()=>Readable.from([pdf]),ask:async(prompt,bytes)=>{
            requests++;
            assert.equal(prompt,"resuma este documento");assert.deepEqual(bytes,pdf);
            return {text:"Resumo de teste."};
        }});
        assert.deepEqual(await analyze(c),{text:"Resumo de teste.",provider:"gemini"});
        assert.equal(requests,1);
        for(const bad of [{...c,isOwner:false},{...c,naturalOwnerVerified:false},{...c,isCommand:true},{...c,isInternal:true},{...c,text:"Resuma outro documento"}]){
            assert.equal(selectDocument(bad),null);
        }
    }
});
test("direct PDF captions do not unwrap private media or accept non-PDF and implicit prompts",()=>{
    const {documentCaption}=require("../src/utils/aiDocument");
    const direct={...node,caption:"Resuma este PDF"};
    for(const content of [
        {documentMessage:{...direct,viewOnce:true}},
        {ephemeralMessage:{message:{documentMessage:direct}}},
        {viewOnceMessageV2:{message:{documentMessage:direct}}},
        {documentWithCaptionMessage:{message:{ephemeralMessage:{message:{documentMessage:direct}}}}},
        {documentMessage:{...direct,mimetype:"application/zip"}},
        {documentMessage:{...direct,caption:"Oi"}},
        {documentMessage:{...direct,caption:"Resuma "+"x".repeat(1200)}}
    ])assert.equal(documentCaption(content),"");
});
test("tag mode recognizes the bot in a wrapped PDF caption while off mode ignores it",()=>{
    const {decide}=require("../src/utils/aiChatbot");
    const {documentCaption}=require("../src/utils/aiDocument");
    const c=ctx();c.sock={user:{id:"555@s.whatsapp.net"}};
    c.message.message={documentWithCaptionMessage:{message:{documentMessage:{...node,caption:"@555 resuma este PDF",contextInfo:{mentionedJid:["555@s.whatsapp.net"]}}}}};
    c.text=documentCaption(c.message.message);
    assert.equal(decide(c,{mode:"tag"},"Bot"),"ai");
    assert.equal(decide(c,{mode:"off"},"Bot"),"ignore");
});

test("larger PDF path preserves bytes and bounds the serialized provider request",async()=>{
    const {MAX_PDF_BODY}=require("../src/utils/aiDocument");
    // Synthetic envelope fixture, not a claim of complete PDF parsing.
    assert.equal(MAX_PDF,8*1024*1024);
    const header=Buffer.from("%PDF-1.7\n"),end=Buffer.from("\n%%EOF\n");
    const bytes=Buffer.concat([header,Buffer.alloc(MAX_PDF-header.length-end.length,32),end]);
    const collected=await collectDocument({...node,fileLength:bytes.length},{download:async()=>Readable.from([bytes.subarray(0,1024),bytes.subarray(1024)])});
    assert.equal(collected.length,MAX_PDF);
    assert.ok(collected.equals(bytes));
    const prev=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="synthetic";
    try{
        const result=await askGeminiDocument("Resuma o PDF",collected,{history:"Contexto anterior.",requestDocument:async config=>{
            assert.equal(config.maxBodyLength,MAX_PDF_BODY);
            assert.ok(Buffer.byteLength(JSON.stringify(config.data))<MAX_PDF_BODY);
            assert.ok(config.timeout>0&&config.timeout<=75000,"remaining request timeout must stay within the 75-second budget");
            assert.equal(config.maxRedirects,0);
            const media=config.data.contents[0].parts.at(-1).inlineData;
            assert.ok(Buffer.from(media.data,"base64").equals(bytes));
            assert.equal(config.data.tools,undefined);
            return {candidates:[{content:{parts:[{text:"Resumo sintético."}]}}]};
        }});
        assert.equal(result.text,"Resumo sintético.");
    }finally{if(prev===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prev;}
});
test("large or unknown PDF occupies exclusive capacity before any provider upload",async()=>{
    let release,downloads=0;
    const gate=new Promise(r=>{release=r;});
    const analyze=createDocument({download:async()=>{downloads++;return Readable.from([pdf]);},ask:async()=>{await gate;return {text:"ok"};}});
    const largeContext=ctx(sender,{documentMessage:{...node,fileLength:undefined}});
    const a=analyze(largeContext);
    try{
        await assert.rejects(analyze(ctx()),{code:"document_busy"});
        assert.equal(downloads,1);
    }finally{release();}
    await a;
    assert.equal((await analyze(ctx())).text,"ok");
});
test("underdeclared large PDFs do not start another large provider upload",async()=>{
    const {LARGE_PDF}=require("../src/utils/aiDocument");
    const big=Buffer.concat([Buffer.from("%PDF-1.7\n"),Buffer.alloc(LARGE_PDF,32),Buffer.from("\n%%EOF\n")]);
    let release,arrived;const gate=new Promise(r=>{release=r;});const ready=new Promise(r=>{arrived=r;});
    let reads=0,uploads=0;
    const analyze=createDocument({download:async()=>Readable.from([++reads===1?pdf:big]),ask:async()=>{uploads++;arrived();await gate;return {text:"ok"};}});
    const a=analyze(ctx());
    await ready;
    try{
        await assert.rejects(analyze(ctx()),{code:"document_busy"});
        assert.equal(uploads,1);
    }finally{release();}
    await a;
});

test("direct ordinary PDFs addressed only by the configured bot name use a default summary",async()=>{
 const {documentCaption}=require("../src/utils/aiDocument");
 const botName="Nébula",options={botName};
 for(const wrap of [node=>({documentMessage:node}),node=>({documentWithCaptionMessage:{message:{documentMessage:node}}})]){
    const direct={...node,caption:"Ei Nébula!"};
    const c=ctx();c.message.message=wrap(direct);c.text=documentCaption(c.message.message,options);
    assert.equal(c.text,"Ei Nébula!");
    assert.equal(selectDocument(c,options),direct);
    const analyze=createDocument({botName,download:async()=>Readable.from([pdf]),ask:async(prompt,bytes)=>{assert.equal(prompt,"Resuma este PDF.");assert.deepEqual(bytes,pdf);return {text:"Resumo."};}});
    assert.equal((await analyze(c)).text,"Resumo.");
    assert.equal(selectDocument({...c,naturalOwnerVerified:false},options),null);
    assert.equal(documentCaption(wrap({...direct,caption:"Oi"}),options),"");
    assert.equal(documentCaption(wrap({...direct,viewOnce:true}),options),"");
    assert.equal(documentCaption(wrap({...direct,contextInfo:{expiration:60}}),options),"");
 }
});
