"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const {selectVideo,validateMp4,collectVideo,createVideo,MAX_VIDEO}=require("../src/utils/aiVideo");
const {askGeminiVideo}=require("../src/utils/aiProviders");
const chat="123-456@g.us",sender="333@s.whatsapp.net";
const node={mimetype:"video/mp4",seconds:1};
function context(participant=sender,quotedMessage={videoMessage:node},remoteJid=chat){
    return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"video-test",text:"Resuma este vídeo",message:{key:{id:"fixture",remoteJid:chat,participant:sender,fromMe:false},message:{extendedTextMessage:{contextInfo:{stanzaId:"video",participant,remoteJid,quotedMessage}}}}};
}
function box(type,payload){
    const b=Buffer.alloc(8+payload.length);b.writeUInt32BE(b.length);b.write(type,4);payload.copy(b,8);return b;
}
// Synthetic MP4 envelope fixture, not a decodable video.
function fixture(duration=1000,scale=1000,version=0){
    const header=Buffer.alloc(version===1?32:20);header[0]=version;
    if(version===1){header.writeUInt32BE(scale,20);header.writeBigUInt64BE(BigInt(duration),24);}
    else{header.writeUInt32BE(scale,12);header.writeUInt32BE(duration,16);}
    return Buffer.concat([box("ftyp",Buffer.from("isom0000")),box("moov",Buffer.concat([box("mvhd",header),box("trak",Buffer.alloc(0))])),box("mdat",Buffer.from([1]))]);
}
test("video accepts explicit same-owner direct or quoted ordinary video only",()=>{
    const c=context();assert.equal(selectVideo(c),node);
    assert.equal(selectVideo({...c,message:{...c.message,message:{videoMessage:node}}}),node);
    for(const bad of [{...c,isOwner:false},{...c,naturalOwnerVerified:false},{...c,isCommand:true},{...c,isInternal:true},{...c,text:"Oi"},context("444@s.whatsapp.net"),context(sender,{videoMessage:node},"999@g.us"),context(sender,{videoMessage:{...node,viewOnce:true}}),context(sender,{ephemeralMessage:{message:{videoMessage:node}}}),context(sender,{viewOnceMessageV2:{message:{videoMessage:node}}}),{...c,message:{...c.message,message:{videoMessage:{...node,viewOnce:true}}}}])assert.equal(selectVideo(bad),null);
});
test("MP4 envelope validation supports both duration header versions and rejects malformed or oversized input",()=>{
    for(const bytes of [fixture(),fixture(60000),fixture(1000,1000,1)])assert.equal(validateMp4(bytes),bytes);
    const video=fixture();
    for(const b of [Buffer.from("not video"),video.subarray(0,-1),Buffer.concat([video,Buffer.from("x")]),Buffer.concat([video,box("moof",Buffer.alloc(0))]),fixture(1,0)])assert.throws(()=>validateMp4(b),{code:"video_format"});
    assert.throws(()=>validateMp4(fixture(60001)),{code:"video_limit"});
    assert.throws(()=>validateMp4(Buffer.alloc(MAX_VIDEO+1)),{code:"video_limit"});
});
test("video download enforces MIME, declared and streamed bytes, duration and timeout",async()=>{
    const video=fixture(),download=async()=>Readable.from([video.subarray(0,10),video.subarray(10)]);
    assert.deepEqual(await collectVideo(node,{download}),video);
    await assert.rejects(collectVideo({...node,mimetype:"video/webm"},{download}),{code:"video_format"});
    await assert.rejects(collectVideo({...node,seconds:61},{download}),{code:"video_limit"});
    await assert.rejects(collectVideo({...node,fileLength:MAX_VIDEO+1},{download}),{code:"video_limit"});
    await assert.rejects(collectVideo(node,{download:async()=>Readable.from([Buffer.alloc(MAX_VIDEO),Buffer.from("x")])}),{code:"video_limit"});
    await assert.rejects(collectVideo(node,{download:async()=>new Promise(()=>{}),timeoutMs:10}),{code:"video_timeout"});
});
test("video analysis downloads authorized input only and bounds concurrency",async()=>{
    const video=fixture();let count=0,release;
    const gate=new Promise(resolve=>{release=resolve;});
    const analyze=createVideo({download:async()=>{count++;return Readable.from([video]);},ask:async(prompt,bytes)=>{assert.equal(prompt,context().text);assert.deepEqual(bytes,video);await gate;return {text:"Resumo."};}});
    assert.equal(await analyze(context("444@s.whatsapp.net")),null);assert.equal(count,0);
    const a=analyze(context());
    try{await assert.rejects(analyze(context()),{code:"video_busy"});}finally{release();}
    assert.deepEqual(await a,{text:"Resumo.",provider:"gemini"});assert.equal(count,1);
});
test("Gemini video request sends MP4 inline with no tools, history, redirects or fallback",async()=>{
    const prev=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="test-key";
    try{
        const video=fixture();
        const result=await askGeminiVideo(context().text,video,{requestVideo:async(config,provider)=>{
            assert.equal(provider,"gemini");assert.equal(config.headers["x-goog-api-key"],"test-key");assert.equal(config.maxRedirects,0);
            assert.equal(config.data.contents.length,1);assert.equal(config.data.contents[0].parts.length,2);
            assert.equal(config.data.contents[0].parts[1].inlineData.mimeType,"video/mp4");
            assert.deepEqual(Buffer.from(config.data.contents[0].parts[1].inlineData.data,"base64"),video);
            assert.equal(config.data.tools,undefined);assert.equal(config.data.contents[0].parts[1].fileData,undefined);
            return {candidates:[{content:{parts:[{thought:true,text:"internal"},{text:"Resumo."}]}}]};
        }});
        assert.equal(result.text,"Resumo.");
    }finally{if(prev===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prev;}
});
