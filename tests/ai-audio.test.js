"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Readable}=require("node:stream");
const {selectAudio,collectAudio,validateOggOpus,createAudio,MAX_AUDIO}=require("../src/utils/aiAudio");
const {askGeminiAudio}=require("../src/utils/aiProviders");
const chat="123-456@g.us",sender="333@s.whatsapp.net";
const node={mimetype:"audio/ogg; codecs=opus",seconds:1};
function ctx(participant=sender,quotedMessage={audioMessage:node},remoteJid=chat){
    return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"audio-test",text:"Transcreva este áudio",message:{key:{id:"fixture",remoteJid:chat,participant:sender,fromMe:false},message:{extendedTextMessage:{contextInfo:{stanzaId:"voice",participant,remoteJid,quotedMessage}}}}};
}
function page(flags,sequence,granule,body,serial=1){
    const p=Buffer.alloc(28+body.length);
    p.write("OggS");p[5]=flags;p.writeBigUInt64LE(BigInt(granule),6);p.writeUInt32LE(serial,14);p.writeUInt32LE(sequence,18);
    p[26]=1;p[27]=body.length;body.copy(p,28);return p;
}
// Synthetic structural fixture, not a playable or decoded voice recording.
function fixture(granule=48000){
    const head=Buffer.alloc(19);head.write("OpusHead");head[8]=1;head[9]=1;
    return Buffer.concat([page(2,0,0,head),page(4,1,granule,Buffer.from([0xf8]))]);
}
test("audio selects only explicit owner requests about their own ordinary quoted voice note",()=>{
    assert.equal(selectAudio(ctx()),node);
    for(const c of [{...ctx(),isOwner:false},{...ctx(),naturalOwnerVerified:false},{...ctx(),isInternal:true},{...ctx(),isCommand:true},{...ctx(),text:"Oi"},ctx("444@s.whatsapp.net"),ctx(sender,{audioMessage:node},"999@g.us"),ctx(sender,{audioMessage:{...node,viewOnce:true}}),ctx(sender,{ephemeralMessage:{message:{audioMessage:node}}}),ctx(sender,{viewOnceMessageV2:{message:{audioMessage:node}}})]){
        assert.equal(selectAudio(c),null);
    }
    const direct=ctx();direct.message.message={audioMessage:node};
    assert.equal(selectAudio(direct),null);
});
test("audio container validation rejects invalid, truncated, excessive and chained data",()=>{
    const audio=fixture();
    assert.equal(validateOggOpus(audio),audio);
    for(const b of [Buffer.from("not ogg"),audio.subarray(0,-1),Buffer.concat([audio,audio]),Buffer.concat([audio,Buffer.from("x")])])assert.throws(()=>validateOggOpus(b),{code:"audio_format"});
    assert.throws(()=>validateOggOpus(fixture(48000*65)),{code:"audio_limit"});
});
test("audio streaming enforces byte limit, MIME, duration and timeout before provider",async()=>{
    const audio=fixture(),download=async()=>Readable.from([audio.subarray(0,10),audio.subarray(10)]);
    assert.deepEqual(await collectAudio(node,{download}),audio);
    await assert.rejects(collectAudio({...node,mimetype:"audio/mpeg"},{download}),{code:"audio_format"});
    await assert.rejects(collectAudio({...node,seconds:61},{download}),{code:"audio_limit"});
    await assert.rejects(collectAudio({...node,fileLength:MAX_AUDIO+1},{download}),{code:"audio_limit"});
    await assert.rejects(collectAudio(node,{download:async()=>Readable.from([Buffer.alloc(MAX_AUDIO),Buffer.from("x")])}),{code:"audio_limit"});
    await assert.rejects(collectAudio(node,{download:async()=>new Promise(()=>{}),timeoutMs:10}),{code:"audio_timeout"});
});
test("audio analysis does not download unapproved quotes and limits concurrent operations",async()=>{
    let count=0;const audio=fixture();let release;
    const gate=new Promise(resolve=>{release=resolve;});
    const analyze=createAudio({download:async()=>{count++;return Readable.from([audio]);},ask:async(prompt,bytes)=>{assert.equal(prompt,ctx().text);assert.deepEqual(bytes,audio);await gate;return {text:"Teste."};}});
    assert.equal(await analyze(ctx("444@s.whatsapp.net")),null);
    assert.equal(count,0);
    const a=analyze(ctx()),b=analyze(ctx());
    try{await assert.rejects(analyze(ctx()),{code:"audio_busy"});}finally{release();}
    assert.deepEqual(await a,{text:"Teste.",provider:"gemini"});await b;
    assert.equal(count,2);
});
test("Gemini audio sends exactly the prompt and Ogg bytes with no tools, history or redirects",async()=>{
    const prev=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="test-key";
    try{
        const audio=fixture();
        const result=await askGeminiAudio(ctx().text,audio,{requestAudio:async(config,provider)=>{
            assert.equal(provider,"gemini");assert.equal(config.headers["x-goog-api-key"],"test-key");assert.equal(config.maxRedirects,0);
            assert.equal(config.data.contents.length,1);assert.equal(config.data.contents[0].parts.length,2);
            assert.equal(config.data.contents[0].parts[1].inlineData.mimeType,"audio/ogg");
            assert.deepEqual(Buffer.from(config.data.contents[0].parts[1].inlineData.data,"base64"),audio);
            assert.equal(config.data.tools,undefined);
            return {candidates:[{content:{parts:[{thought:true,text:"internal"},{text:"Teste."}]}}]};
        }});
        assert.equal(result.text,"Teste.");
    }finally{if(prev===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prev;}
});

test("mobile audio compatibility uses real FFmpeg-generated Ogg Opus, MP4 AAC and ADTS AAC",async()=>{
    const {spawnSync}=require("node:child_process");
    function generate(args){
        const result=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=0.4",...args,"pipe:1"],{timeout:10000,maxBuffer:1024*1024});
        assert.equal(result.status,0);
        return result.stdout;
    }
    const fixtures=[
        ["audio/ogg; codecs=opus",generate(["-c:a","libopus","-f","ogg"])],
        ["audio/mp4",generate(["-c:a","aac","-movflags","frag_keyframe+empty_moov","-f","mp4"])],
        ["audio/aac",generate(["-c:a","aac","-f","adts"])]
    ];
    for(const [mimetype,bytes] of fixtures){
        const result=await collectAudio({mimetype,seconds:1,fileLength:bytes.length},{download:async()=>Readable.from([bytes])});
        assert.equal(validateOggOpus(result),result);
        const decoded=spawnSync("ffmpeg",["-v","error","-f","ogg","-i","pipe:0","-f","null","-"],{input:result,timeout:10000});
        assert.equal(decoded.status,0);
    }
    await assert.rejects(collectAudio({mimetype:"audio/mp4"},{download:async()=>Readable.from([Buffer.from("invalid media")])}),{code:"audio_container"});
    const {diagnostic}=require("../src/utils/aiVision");
    for(const code of ["audio_format","audio_container","audio_decode","audio_limit","audio_timeout"])assert.equal(diagnostic({code},"download").code,code);
});

test("audio understanding recovers from a transient Gemini 503 without changing media",async()=>{
    const prev=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="test-key";
    try{
        let calls=0;const audio=fixture();
        const result=await askGeminiAudio("Explique",audio,{requestAudio:async(config)=>{
            assert.deepEqual(Buffer.from(config.data.contents[0].parts[1].inlineData.data,"base64"),audio);
            if(++calls===1)throw Object.assign(Error("fixture"),{status:503});
            return {candidates:[{content:{parts:[{text:"Recuperado."}]}}]};
        }});
        assert.equal(calls,2);assert.equal(result.text,"Recuperado.");
    }finally{if(prev===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prev;}
});
