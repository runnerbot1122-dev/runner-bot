"use strict";
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
async function main(){
 const sdk=require("gitplog"),{loader}=require("../src/utils/gitplogSdkProfile");
 assert.throws(()=>require.resolve("@whiskeysockets/baileys"),{code:"MODULE_NOT_FOUND"});
 assert.throws(()=>require("../src/utils/gitplogBootMode").assertLiveSdkMode({}),/GITPLOG_OFFLINE_MIGRATION_ONLY/);
 const env={RUNNER_SDK:"gitplog",RUNNER_AUTH_STORE:"local",RUNNER_GITPLOG_PILOT_SESSION:"gitplog-candidate"};
 const selected=loader.load({sessionId:"gitplog-candidate",env,purpose:"offline"});
 assert.equal(selected.sdk,sdk);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"gitplog-single-auth-"));let socket;
 try{
  const auth=await sdk.useMultiFileAuthState(dir);
  assert.equal(auth.state.creds.registered,false);
  await auth.saveCreds();
  const reopened=await sdk.useMultiFileAuthState(dir);
  assert.equal(reopened.state.creds.registered,false);
  socket=await selected.factory({auth:reopened.state,printQRInTerminal:false,markOnlineOnConnect:false,connectTimeoutMs:3000,defaultQueryTimeoutMs:3000});
  for(const name of ["sendMessage","relayMessage","sendLocationButtonCard"])assert.equal(typeof socket[name],"function",name);
  require("../packages/runner-baileys/gitplog-menu").buildContent({title:"Candidate",subtitle:"Offline",text:"Menu",thumbnail:Buffer.from([255,216,255,224,0,4,0,0,255,217])},sdk.proto);
  console.log("SINGLE_GITPLOG_RUNTIME_OK");
  const adapter=require("../packages/runner-baileys/gitplog-sound-sticker");
  assert.equal(adapter.verifyNativeCodec(sdk),true,"native sound sticker codec");
  const {spawnSync}=require("node:child_process");
  const audio=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=1","-ac","1","-ar","48000","-c:a","libopus","-f","ogg","pipe:1"],{maxBuffer:1024*1024,timeout:15000});
  assert.equal(audio.status,0);
  const webp=await require("sharp")({create:{width:64,height:64,channels:3,background:"#123456"}}).webp().toBuffer();
  const input={webp,clip:{ogg:audio.stdout,seconds:1,waveform:Buffer.alloc(64)}};
  console.log("GITPLOG_SOUND_INPUT_PREPARED");
  let uploads=0;
  const options={logger:require("pino")({level:"silent"}),upload:async()=>({mediaUrl:"https://example.invalid/fixture-"+(++uploads),directPath:"/fixture-"+uploads}),mediaUploadTimeoutMs:5000};
  const built=await adapter.sendNativeSoundSticker({sendMessage:(jid,content)=>sdk.generateWAMessage(jid,content,{...options,userJid:"555@s.whatsapp.net"})},"123@g.us",input);
  assert.equal(built.key.remoteJid,"123@g.us");
  const raw=built.message;
  function shape(message){
   const wrapped=message?.audioStickerMessage?.message?.stickerMessage,direct=message?.stickerMessage;
   return {keys:Object.keys(message||{}),wrapped:!!wrapped,wrappedAudio:!!wrapped?.audioMessage,direct:!!direct,directAudio:!!direct?.audioMessage};
  }
  console.log("GITPLOG_SOUND_RAW_SHAPE",JSON.stringify(shape(raw)));
  console.log("GITPLOG_SOUND_NATIVE_PREPARED",uploads);
  const codec=sdk.proto.Message,decoded=codec.decode(codec.encode(codec.fromObject(raw)).finish());
  console.log("GITPLOG_SOUND_DECODED_SHAPE",JSON.stringify(shape(decoded)));
  const sticker=decoded.audioStickerMessage?.message?.stickerMessage||decoded.stickerMessage;
  assert.ok(sticker?.audioMessage,"native sticker audio metadata missing");
  assert.ok(sticker.audioMessage.mediaKey?.length,"native sound upload metadata missing");
  assert.equal(uploads,2);
  const bytes=Buffer.from(sdk.encodeWAMessage(decoded)),padding=bytes.at(-1);
  assert.ok(padding>=1&&padding<=16&&bytes.subarray(-padding).every(x=>x===padding));
  const wire=codec.decode(bytes.subarray(0,-padding));
  console.log("GITPLOG_SOUND_WIRE_SHAPE",JSON.stringify(shape(wire)));
  const serialized=wire.audioStickerMessage?.message?.stickerMessage||wire.stickerMessage;
  assert.ok(serialized?.audioMessage?.mediaKey?.length,"audio metadata absent after native serializer");
  assert.deepEqual(Buffer.from(serialized.audioMessage.mediaKey),Buffer.from(sticker.audioMessage.mediaKey));
  console.log("GITPLOG_NATIVE_SOUND_STICKER_OK; generated local synthetic media, stub uploads, actual codec and serializer");
  const bundled=await require("../src/utils/soundStickerKit").getSoundStickerKit();
  assert.equal(bundled.stickerAudioReady(),true);
  console.log("GITPLOG_SOUND_KIT_BINDING_OK");
  const identity=require("../src/utils/aiPollSdkVersion");
  assert.equal(identity.sdkVersion(sdk),"1.1.1");
  assert.equal(identity.exactOfficialFactory(selected.factory),false);
  console.log("GITPLOG_IDENTITY_OK");
  const rich=require("../src/utils/aiRichEngineV2");
  const table=require("../src/utils/aiNativeTableTransport");
  const status=[];
  for(const variant of ["classic","unified","hybrid","classic3"]){
   try{rich.prepare(rich.fixture(),{baileys:sdk,variant});status.push({variant,status:"encoded"});}
   catch(e){status.push({variant,status:"not_verified",code:String(e?.message||"unknown").slice(0,100)});}
  }
  for(const variant of ["classic","unified"]){
   try{table.prepareNativeTable(rich.fixture(),{baileys:sdk,chat:"123@g.us",userJid:"555@s.whatsapp.net",variant});status.push({variant:"native_"+variant,status:"encoded"});}
   catch(e){status.push({variant:"native_"+variant,status:"not_verified",code:String(e?.message||"unknown").slice(0,100)});}
  }
  console.log("GITPLOG_RICH_CODEC_MATRIX",JSON.stringify(status));
  console.log("GITPLOG_RICH_HELPER",typeof socket.sendRichAIResponse==="function"?"PRESENT":"ABSENT");
  // Measure the real unmodified poll codec before adapting legacy experiments.
  const poll=sdk.proto.Message.PollCreationMessage;
  const original={name:"Synthetic",selectableOptionsCount:1,options:[{optionName:"A"},{optionName:"B"}],endTime:1800000000000,hideParticipantName:false,allowAddOption:true};
  const got=poll.decode(poll.encode(poll.fromObject(original)).finish());
  console.log("GITPLOG_NATIVE_POLL_FIELDS",JSON.stringify({endTime:String(got.endTime??""),hideParticipantName:Object.hasOwn(got,"hideParticipantName")?got.hideParticipantName:null,allowAddOption:Object.hasOwn(got,"allowAddOption")?got.allowAddOption:null}));
  assert.ok(status.every(x=>x.status==="encoded"),"one or more rich variants not verified");
  // Exercise the actual public poll generator independently of the older
  // offline experiments. Preserve the entire serialized message and secret.
  const {verifyGitplogPoll}=require("../src/utils/gitplogPollVerifier");
  const now=()=>Date.parse("2026-12-07T21:00:00.000Z");
  const expiry=new Date(now()+3600000).toISOString();
  let pollCases=0;
  const failed=[];
  for(const selectableCount of [0,1,2])for(const hideVoter of [undefined,false,true])for(const canAddOption of [undefined,false,true])for(const endDate of [undefined,expiry]){
   const input={name:"Synthetic choice",values:["A","B"],selectableCount,...(hideVoter===undefined?{}:{hideVoter}),...(canAddOption===undefined?{}:{canAddOption}),...(endDate===undefined?{}:{endDate})};
   const result=await verifyGitplogPoll(input,{baileys:sdk,now});
   pollCases++;
   if(!result.supported)failed.push({selectableCount,hideVoter,canAddOption,expiry:!!endDate,unsupported:result.unsupported});
  }
  console.log("GITPLOG_NATIVE_POLL_MATRIX",JSON.stringify({cases:pollCases,passed:pollCases-failed.length,failed}));
  assert.equal(failed.length,0,"native public poll generation must preserve fields and secret");
 }finally{try{socket?.end?.();}finally{await fs.rm(dir,{recursive:true,force:true});}}
}
main().then(()=>process.exit(0),e=>{console.error("SINGLE_GITPLOG_PROBE_FAILED",e?.code||e?.message||"REVIEW_REQUIRED");
const cause=e?.cause||e;console.error("GITPLOG_PROBE_STACK",String(cause?.stack||"").split("\n").slice(0,7).join("\n"));process.exit(1);});
