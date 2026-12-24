"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const os=require("node:os");
const {Readable}=require("node:stream");
const {createTranscriber}=require("../src/utils/aiLocalWhisper");
const {createVoiceConversation}=require("../src/utils/aiVoiceConversation");
function page(flags,seq,granule,body){const p=Buffer.alloc(28+body.length);p.write("OggS");p[5]=flags;p.writeBigUInt64LE(BigInt(granule),6);p.writeUInt32LE(1,14);p.writeUInt32LE(seq,18);p[26]=1;p[27]=body.length;body.copy(p,28);return p;}
function fixture(){const h=Buffer.alloc(19);h.write("OpusHead");h[8]=1;h[9]=1;return Buffer.concat([page(2,0,0,h),page(4,1,48000,Buffer.from([0xf8]))]);}
test("local transcriber uses single-thread Portuguese inference and removes temporary audio",async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"runner-test-"));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 for(const file of ["whisper-cli","ggml-tiny.bin"])await fs.writeFile(path.join(root,file),"fixture");
 let calls=0;
 const transcribe=createTranscriber({root,tempRoot:root,execute:async(cmd,args,{timeoutMs})=>{
  calls++;assert.ok(timeoutMs<=90000);
  if(cmd==="ffmpeg"){assert.ok(args.includes("16000"));await fs.writeFile(args.at(-1),Buffer.alloc(100));}
  else{assert.equal(cmd,path.join(root,"whisper-cli"));assert.equal(args[args.indexOf("-l")+1],"pt");assert.equal(args[args.indexOf("-t")+1],"1");await fs.writeFile(args.at(-1)+".txt","Olá, tudo bem?");}
 }});
 assert.equal(await transcribe(fixture()),"Olá, tudo bem?");assert.equal(calls,2);assert.deepEqual((await fs.readdir(root)).sort(),["ggml-tiny.bin","whisper-cli"]);
});
test("local voice returns only transcription, never calls remote provider, TTS or memory",async()=>{
 const chat="123-456@g.us",sender="333@s.whatsapp.net",sent=[];
 const ctx={chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"local-test",text:"",message:{key:{id:"voice",remoteJid:chat,participant:sender,fromMe:false},message:{audioMessage:{ptt:true,mimetype:"audio/ogg; codecs=opus",seconds:1}}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...args)=>sent.push(args)}};
 const process=createVoiceConversation({getSettings:()=>({mode:"owner",explicit:true}),mode:()=>null,limiter:()=>true,presence:(_c,fn)=>fn(),localEnabled:()=>true,download:async()=>Readable.from([fixture()]),transcribe:async bytes=>{assert.deepEqual(bytes,fixture());return "Teste local";},ask:()=>assert.fail("remote provider"),synthesize:()=>assert.fail("TTS"),contextStore:{begin:()=>assert.fail("memory"),complete:()=>assert.fail("memory")}});
 assert.equal(await process(ctx),true);assert.match(sent[0][1].text,/Transcrição local:\nTeste local/);
});
