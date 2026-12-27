"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const sharp=require("sharp");
const {selectImage,collectImage,prepareImage,createVision,MAX_INPUT,MAX_OUTPUT}=require("../src/utils/aiVision");
const {askGeminiImage}=require("../src/utils/aiProviders");
const chat="123-456@g.us",sender="333@s.whatsapp.net";
const image={mimetype:"image/png",fileLength:42};
const base={chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"vision-test",text:"Analise esta imagem",message:{key:{id:"fixture",remoteJid:chat,participant:sender,fromMe:false},message:{imageMessage:image}}};
function message(content){return {...base,message:{...base.message,message:content}};}
function quote(participant=sender,quotedMessage={imageMessage:image},remoteJid=chat){return message({extendedTextMessage:{text:base.text,contextInfo:{stanzaId:"quoted",participant,remoteJid,quotedMessage}}});}
test("vision accepts explicit direct and same-sender quoted images only from verified owner scope",()=>{
    assert.equal(selectImage(base),image);
    assert.equal(selectImage(quote()),image);
    const privateContext={...base,chat:sender,isGroup:false,message:{...base.message,key:{id:"private",remoteJid:sender,fromMe:false}}};
    assert.equal(selectImage(privateContext),image);
    for(const c of [{...base,text:"oi"},{...base,naturalOwnerVerified:false},{...base,isOwner:false},{...base,isCommand:true},{...base,isInternal:true},{...base,sender:"444@s.whatsapp.net"},quote("444@s.whatsapp.net"),quote(sender,{imageMessage:image},"999@g.us"),quote(sender,{viewOnceMessageV2:{message:{imageMessage:image}}}),message({ephemeralMessage:{message:{imageMessage:image}}}),message({imageMessage:{...image,viewOnce:true}}),message({viewOnceMessage:{message:{imageMessage:image}}}),message({conversation:base.text})]){
        assert.equal(selectImage(c),null);
    }
});
test("image download bounds declared and streamed bytes, rejects unsupported MIME and expires",async()=>{
    assert.deepEqual(await collectImage(image,{download:async()=>Readable.from([Buffer.from("abc"),Buffer.from("def")])}),Buffer.from("abcdef"));
    await assert.rejects(collectImage({...image,fileLength:MAX_INPUT+1},{download:async()=>{throw Error("must not download");}}),{code:"vision_limit"});
    await assert.rejects(collectImage({...image,mimetype:"application/pdf"},{download:async()=>{throw Error("must not download");}}),{code:"vision_format"});
    await assert.rejects(collectImage(image,{download:async()=>Readable.from([Buffer.alloc(MAX_INPUT),Buffer.from("x")])}),{code:"vision_limit"});
    await assert.rejects(collectImage(image,{download:async()=>new Promise(()=>{}),timeoutMs:10}),{code:"vision_timeout"});
    await assert.rejects(collectImage(image,{download:async()=>Readable.from([])}),{code:"vision_format"});
});
test("image normalization produces bounded JPEG, strips metadata and rejects invalid image",async()=>{
    const png=await sharp({create:{width:1600,height:800,channels:3,background:"#ffffff"}}).png().toBuffer();
    const output=await prepareImage(png);
    const meta=await sharp(output).metadata();
    assert.equal(meta.format,"jpeg");
    assert.deepEqual([meta.width,meta.height],[1280,640]);
    assert.ok(output.length<=MAX_OUTPUT);
    await assert.rejects(prepareImage(Buffer.from("not an image")),{code:"vision_format"});
});
test("vision does not send unapproved attachments, and only sends normalized image and explicit text to provider",async()=>{
    const png=await sharp({create:{width:8,height:8,channels:3,background:"#ffffff"}}).png().toBuffer();
    let downloads=0,requests=0;
    const analyze=createVision({download:async()=>{downloads++;return Readable.from([png]);},ask:async(prompt,bytes)=>{requests++;assert.equal(prompt,base.text);assert.equal((await sharp(bytes).metadata()).format,"jpeg");return {text:"Imagem branca."};}});
    assert.equal(await analyze(quote("444@s.whatsapp.net")),null);
    assert.equal(downloads,0);
    assert.deepEqual(await analyze(base),{text:"Imagem branca.",provider:"gemini"});
    assert.equal(downloads,1);assert.equal(requests,1);
});
test("vision Gemini request has one text and JPEG part, no tools, history or automatic fallback",async()=>{
    const previous=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="test-key";
    try{
        const jpeg=await sharp({create:{width:2,height:2,channels:3,background:"white"}}).jpeg().toBuffer();
        const result=await askGeminiImage("Analise esta imagem",jpeg,{requestImage:async(config,provider)=>{
            assert.equal(provider,"gemini");
            assert.equal(config.headers["x-goog-api-key"],"test-key");
            assert.equal(config.data.contents.length,1);
            assert.equal(config.data.contents[0].parts.length,2);
            assert.equal(config.data.contents[0].parts[1].inlineData.mimeType,"image/jpeg");
            assert.deepEqual(Buffer.from(config.data.contents[0].parts[1].inlineData.data,"base64"),jpeg);
            assert.equal(config.data.tools,undefined);
            return {candidates:[{content:{parts:[{thought:true,text:"internal"},{text:"Imagem branca."}]}}]};
        }});
        assert.equal(result.text,"Imagem branca.");
    }finally{if(previous===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=previous;}
});

test("vision download location is restricted to the WhatsApp media CDN",()=>{
    const {approvedMediaLocation}=require("../src/utils/aiVision");
    assert.equal(approvedMediaLocation({directPath:"/v/t62.7118-24/test.enc?x=1"}),"https://mmg.whatsapp.net/v/t62.7118-24/test.enc?x=1");
    assert.equal(approvedMediaLocation({url:"https://mmg.whatsapp.net/test.enc"}),"https://mmg.whatsapp.net/test.enc");
    for(const node of [{url:"http://mmg.whatsapp.net/test"},{url:"https://mmg.whatsapp.net.example.invalid/test"},{url:"https://mmg.whatsapp.net@localhost/test"},{url:"https://user@mmg.whatsapp.net/test"},{directPath:"//localhost/test"},{directPath:"@localhost/test"}])assert.throws(()=>approvedMediaLocation(node),{code:"vision_format"});
});

test("vision diagnostics distinguish download, decoding and provider failures without secrets",async()=>{
    const download=async()=>Readable.from([Buffer.from("fixture")]);
    const prepare=async()=>Buffer.from("normalized");
    const ask=async()=>({text:"Imagem."});
    const privateValue="secret-url-or-token";
    const failure=()=>Object.assign(Error(privateValue),{code:"ERR_BAD_REQUEST",response:{status:403,data:{error:{message:privateValue}}}});
    const cases=[
        ["download",{download:async()=>{throw failure();},prepare,ask}],
        ["prepare",{download,prepare:async()=>{throw failure();},ask}],
        ["provider",{download,prepare,ask:async()=>{throw failure();}}]
    ];
    for(const [phase,options] of cases){
        await assert.rejects(createVision(options)(base),error=>{
            assert.deepEqual(error.visionDiagnostic,{phase,code:"ERR_BAD_REQUEST",status:403});
            assert.equal(error.message,"ERR_BAD_REQUEST");
            assert.equal(error.response,undefined);
            assert.equal(error.cause,undefined);
            assert.ok(!JSON.stringify(error).includes(privateValue));
            return true;
        });
    }
    const {diagnostic}=require("../src/utils/aiVision");
    assert.deepEqual(diagnostic({code:privateValue,status:privateValue},"provider"),{phase:"provider",code:"unknown_error",status:null});
    assert.deepEqual(diagnostic({output:{statusCode:410}},"download"),{phase:"download",code:"unknown_error",status:410});
});

test("Gemini vision uses supported default model and preserves an explicit model override",async()=>{
    const savedKey=process.env.GEMINI_API_KEY,savedModel=process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY="test-key";
    try{
        const jpeg=await sharp({create:{width:2,height:2,channels:3,background:"white"}}).jpeg().toBuffer();
        delete process.env.GEMINI_MODEL;
        const requestFor=expected=>async(config,provider)=>{
            assert.equal(provider,"gemini");
            assert.equal(config.url,"https://generativelanguage.googleapis.com/v1beta/models/"+expected+":generateContent");
            assert.equal(config.maxRedirects,0);
            return {candidates:[{content:{parts:[{text:"Imagem branca."}]}}]};
        };
        const result=await askGeminiImage("Analise esta imagem",jpeg,{requestImage:requestFor("gemini-3.5-flash-lite")});
        assert.equal(result.model,"gemini-3.5-flash-lite");
        process.env.GEMINI_MODEL="gemini-3.8-flash";
        const overridden=await askGeminiImage("Analise esta imagem",jpeg,{requestImage:requestFor("gemini-3.8-flash")});
        assert.equal(overridden.model,"gemini-3.8-flash");
    }finally{
        if(savedKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=savedKey;
        if(savedModel===undefined)delete process.env.GEMINI_MODEL;else process.env.GEMINI_MODEL=savedModel;
    }
});

test("detail mode keeps text-heavy screenshots sharper without increasing upload limit",async()=>{
 const {needsImageDetail}=require("../src/utils/aiVision");
 assert.equal(needsImageDetail("oq tá errado nesse print?"),true);
 assert.equal(needsImageDetail("descreva a paisagem"),false);
 const input=await sharp({create:{width:2400,height:1200,channels:3,background:"white"}}).png().toBuffer();
 const detail=await prepareImage(input,{detailed:true});
 const meta=await sharp(detail).metadata();
 assert.deepEqual([meta.width,meta.height],[2048,1024]);
 assert.ok(detail.length<=MAX_OUTPUT);
 assert.equal(meta.exif,undefined);
 const ordinary=await prepareImage(input);
 assert.equal((await sharp(ordinary).metadata()).width,1280);
});
test("vision passes screenshot detail hint to preparation based on current user question",async()=>{
 const source=Buffer.from("synthetic");
 let detail;
 const analyze=createVision({download:async()=>Readable.from([source]),prepare:async(bytes,options)=>{assert.deepEqual(bytes,source);detail=options.detailed;return Buffer.from("normalized");},ask:async()=>({text:"Descrição."})});
 const result=await analyze({...base,text:"oq tá errado nesse print?"});
 assert.equal(result.text,"Descrição.");assert.equal(detail,true);
});
