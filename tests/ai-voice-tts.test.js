"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");
const {speechText,parsePcm,requestSpeech,encodeVoice,MAX_PCM,MODEL}=require("../src/utils/aiVoiceTts");
const {validateOggOpus}=require("../src/utils/aiAudio");
function pcmFixture(){
    const bytes=Buffer.alloc(24000);
    for(let i=0;i<bytes.length/2;i++)bytes.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/24000)*1000),i*2);
    return bytes;
}
function response(pcm=pcmFixture()){return {status:"completed",steps:[{type:"model_output",content:[{type:"audio",mime_type:"audio/l16",data:pcm.toString("base64")}]}]};}
test("TTS uses fixed synthetic voice, stateless REST audio request and no tools",async()=>{
    const old=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="fixture-key";
    try{
        const result=await requestSpeech("**Olá** <laugh>",{request:async(config)=>{
            assert.equal(config.url,"https://generativelanguage.googleapis.com/v1beta/interactions");
            assert.equal(config.headers["x-goog-api-key"],"fixture-key");assert.equal(config.maxRedirects,0);
            assert.equal(config.data.model,MODEL);assert.equal(config.data.store,false);assert.equal(config.data.stream,false);
            assert.deepEqual(config.data.response_format,{type:"audio",mime_type:"audio/l16",sample_rate:24000});
            assert.deepEqual(config.data.generation_config.speech_config,[{voice:"Kore"}]);
            assert.equal(config.data.input[0].content[0].text,"Olá");assert.equal(config.data.tools,undefined);
            return response();
        }});
        assert.deepEqual(result,pcmFixture());
    }finally{if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;}
});
test("TTS rejects incomplete, malformed, oversized, wrong-format and ambiguous audio",()=>{
    assert.deepEqual(parsePcm(response()),pcmFixture());
    assert.equal(speechText("x".repeat(901)),"");
    assert.equal(speechText("<laugh>"),"");
    const wrong=response();wrong.steps[0].content[0].mime_type="audio/mp3";
    const invalid=response();invalid.steps[0].content[0].data="AAAA====";
    const multiple=response();multiple.steps[0].content.push(multiple.steps[0].content[0]);
    for(const item of [{...response(),status:"failed"},wrong,invalid,multiple,response(Buffer.alloc(4801)),response(Buffer.alloc(MAX_PCM+2)),response(Buffer.alloc(2))])assert.throws(()=>parsePcm(item),{code:"tts_format"});
});
test("real FFmpeg encodes PCM to decodable bounded mono Ogg Opus",async()=>{
    const audio=await encodeVoice(pcmFixture());
    assert.equal(validateOggOpus(audio),audio);
    const decoded=spawnSync("ffmpeg",["-v","error","-f","ogg","-i","pipe:0","-f","null","-"],{input:audio,timeout:10000});
    assert.equal(decoded.status,0);
    await assert.rejects(encodeVoice(Buffer.alloc(MAX_PCM+2)),{code:"tts_format"});
});

test("speech synthesis recovers after Gemini 503 with identical speech request",async()=>{
    const prev=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY="test-key";
    try{
        let calls=0,first;
        const result=await requestSpeech("Olá.",{request:async(config)=>{
            if(++calls===1){first=config.data;throw Object.assign(Error("fixture"),{status:503});}
            assert.deepEqual(config.data,first);return response();
        }});
        assert.equal(calls,2);assert.deepEqual(result,pcmFixture());
    }finally{if(prev===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prev;}
});
