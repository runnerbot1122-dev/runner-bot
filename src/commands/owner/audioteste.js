"use strict";
const fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os");
const {execFile}=require("node:child_process"),{promisify}=require("node:util");
const {allowed}=require("../../utils/aiDeveloperInspector");
const {convertOpus}=require("../../utils/runnerAudioPilotConversion");
const sendNYXMedia=require("../../utils/sendNYXMedia");
const exec=promisify(execFile);
async function fixture(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"runner-audio-pilot-"));
 try{
  const input=path.join(dir,"fixture.wav"),output=path.join(dir,"fixture.ogg");
  await exec("ffmpeg",["-nostdin","-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=2","-af","volume=0.25","-c:a","pcm_s16le",input],{timeout:15000,maxBuffer:65536});
  await convertOpus(input,output,AbortSignal.timeout(60000),2000);
  const buffer=await fs.readFile(output);
  if(!buffer.length||buffer.length>128*1024||buffer.subarray(0,4).toString()!=="OggS")throw Error("FIXTURE_INVALID");
  return buffer;
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
function createAudioTest({make=fixture,send=sendNYXMedia,now=Date.now}={}){
 let busy=false,last=-Infinity;
 return {
  name:"audioteste",description:"Testa envio Gitplog com áudio sintético (dono, privado)",
  async execute(ctx){
   if(!allowed(ctx)||ctx.isInternal||ctx.aiToolCall===true||!ctx.message?.key?.id)return {ok:false,code:"forbidden"};
   const args=ctx.args||[];
   const mode=args[0];
   const reply=text=>ctx.replyNYX(text,"bot");
   if(args.length!==1||!["audio","documento"].includes(mode)){
    await reply("Uso: "+ctx.prefix+"audioteste audio | documento");
    return {ok:false,code:"usage"};
   }
   if(busy||now()-last<15000){await reply("Teste em andamento ou executado recentemente.");return {ok:false,code:"busy"};}
   busy=true;last=now();let stage="conversion";
   try{
    const buffer=await make();
    if(!Buffer.isBuffer(buffer)||buffer.length<4||buffer.length>128*1024||buffer.subarray(0,4).toString()!=="OggS")throw Error("INVALID_FIXTURE");
    const payload={mimetype:"audio/ogg; codecs=opus"};
    if(mode==="audio"){payload.audio=buffer;payload.ptt=false;}
    else{payload.document=buffer;payload.fileName="teste-opus.ogg";}
    stage="delivery";
    await send(ctx.sock,ctx.chat,payload,ctx.message);
    console.log("[AUDIO TEST] SUBMITTED FORMAT="+mode+" BYTES="+buffer.length);
    return {ok:true,status:"submitted_unverified",format:mode,bytes:buffer.length};
   }catch{
    console.warn("[AUDIO TEST] FAILED STAGE="+stage);
    await reply(stage==="delivery"?"Não foi possível confirmar o envio. Confira a conversa antes de repetir.":"Falha na geração do áudio de teste.");
    return {ok:false,code:stage==="delivery"?"submission_uncertain":"conversion_failed"};
   }finally{busy=false;}
  }
 };
}
module.exports=createAudioTest();
module.exports.createAudioTest=createAudioTest;
