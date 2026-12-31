"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os");
const {execFile}=require("node:child_process"),{promisify}=require("node:util");
const {proto}=require("gitplog");
const sendNYXMedia=require("../src/utils/sendNYXMedia");
const {convertOpus}=require("../src/utils/runnerAudioPilotConversion");
const exec=promisify(execFile);
test("real synthetic Opus passes through Gitplog audio and document serialization",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"runner-opus-wire-"));
 try{
  const input=path.join(dir,"fixture.wav"),output=path.join(dir,"fixture.ogg");
  await exec("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=2","-c:a","pcm_s16le",input],{timeout:15000});
  await convertOpus(input,output,AbortSignal.timeout(60000),2000);
  const buffer=await fs.readFile(output),dest="10000000001@s.whatsapp.net",sent=[];
  assert.equal(buffer.subarray(0,4).toString(),"OggS");
  const sock={user:{id:"10000000000@s.whatsapp.net"},waUploadToServer:async()=>({mediaUrl:"https://example.invalid/fixture",directPath:"/fixture"}),relayMessage:async(chat,message,options)=>{assert.equal(chat,dest);assert.ok(options.messageId);sent.push(proto.Message.decode(proto.Message.encode(message).finish()));}};
  await sendNYXMedia(sock,dest,{audio:buffer,mimetype:"audio/ogg; codecs=opus",ptt:false});
  await sendNYXMedia(sock,dest,{document:buffer,mimetype:"audio/ogg; codecs=opus",fileName:"fixture.ogg"});
  assert.equal(sent.length,2);
  assert.equal(sent[0].audioMessage.mimetype,"audio/ogg; codecs=opus");
  assert.equal(sent[0].audioMessage.ptt,false);
  assert.equal(sent[1].documentMessage.mimetype,"audio/ogg; codecs=opus");
  assert.equal(sent[1].documentMessage.fileName,"fixture.ogg");
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
