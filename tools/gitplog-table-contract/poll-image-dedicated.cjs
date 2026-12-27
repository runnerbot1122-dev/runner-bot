"use strict";
// Synthetic local PNGs and an in-memory mock upload. Never contact a host or
// create a socket. This tests generator/codec retention, not media delivery.
const assert=require("node:assert/strict");
const zlib=require("node:zlib");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const sdk=require("gitplog");
const codec=sdk.proto.Message;
const {prepareImagePoll}=require("./src/utils/gitplogPollImages");
const {parseAdvancedPollCommand,prepareParsedImagePoll}=require("./src/utils/gitplogPollInput");
function crc(buf){
 let c=0xffffffff;
 for(const x of buf){c^=x;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}
 return (c^0xffffffff)>>>0;
}
function chunk(name,data){
 const type=Buffer.from(name),body=Buffer.concat([type,data]),head=Buffer.alloc(4),tail=Buffer.alloc(4);
 head.writeUInt32BE(data.length);tail.writeUInt32BE(crc(body));return Buffer.concat([head,body,tail]);
}
function png(rgb){
 const n=32,header=Buffer.alloc(13);header.writeUInt32BE(n,0);header.writeUInt32BE(n,4);header[8]=8;header[9]=2;
 const rows=Buffer.alloc(n*(1+n*3));
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)Buffer.from(rgb).copy(rows,y*(1+n*3)+1+x*3);
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",zlib.deflateSync(rows)),chunk("IEND",Buffer.alloc(0))]);
}
const red=png([240,50,50]),blue=png([50,80,240]);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"poll-fixture-"));
const redPath=path.join(dir,"red.png"),bluePath=path.join(dir,"blue.png");
fs.writeFileSync(redPath,red);fs.writeFileSync(bluePath,blue);

const logger=require("pino")({level:"silent"});
const helper=sdk.generateWAMessageFromImagePoll;
const jid="10000000000@s.whatsapp.net";
const userJid="10000000001@s.whatsapp.net";
function describe(value){
 const out=[];
 function visit(v,p,d){
  if(d>7||!v||typeof v!=="object"||ArrayBuffer.isView(v))return;
  for(const key of Object.keys(v).slice(0,80)){
   const x=v[key],at=p+"."+key;
   if(ArrayBuffer.isView(x))out.push({path:at,type:"bytes",length:x.byteLength});
   else if(typeof x==="boolean"||typeof x==="number")out.push({path:at,type:typeof x,value:x});
   else if(typeof x==="string")out.push({path:at,type:"string",...(["optionName","name","tag","type"].includes(key)?{value:x.slice(0,80)}:{length:x.length})});
   else if(x&&typeof x.toNumber==="function")out.push({path:at,type:"number",value:x.toNumber()});
   else visit(x,at,d+1);
  }
 }
 visit(value,"message",0);return out;
}
function locate(v){
 const candidates=Object.keys(v||{}).filter(k=>/pollCreationMessage/i.test(k)&&v[k]);
 if(candidates.length!==1)throw Error("POLL_CONTAINER_NOT_IDENTIFIED");
 return {key:candidates[0],poll:v[candidates[0]]};
}
async function trial(name,input,shape){
 const values=Array.isArray(input)?input:input.values;
 let uploads=0;
 const relays=[];
 const relayIds=[];
 const relayMetadata=[];
 const expectedImages=values.filter(v=>v&&typeof v==="object"&&v.image).map(v=>{
  const bytes=Buffer.isBuffer(v.image)?v.image:v.image.url===redPath?red:v.image.url===bluePath?blue:null;
  assert.ok(bytes,"unexpected test asset");
  return {label:v.name,digest:crypto.createHash("sha256").update(bytes).digest("hex")};
 });
 const mockUpload=async(stream)=>{
  if(stream&&typeof stream!=="string"&&typeof stream[Symbol.asyncIterator]==="function"){
   let n=0;for await(const part of stream){if(!ArrayBuffer.isView(part)&&typeof part!=="string")throw Error("MOCK_UPLOAD_CHUNK_TYPE");n+=Buffer.byteLength(part);if(n>1024*1024)throw Error("MOCK_UPLOAD_SIZE_LIMIT");}
  }
  uploads++;
  return {mediaUrl:"https://example.invalid/synthetic-"+uploads,directPath:"/offline-test/"+uploads};
 };
 const end=Array.isArray(input)?new Date(Date.now()+3600000):input.endDate;
 const poll=Array.isArray(input)?{name:"Synthetic image poll",values,selectableCount:1,endDate:end,hideVoter:true,canAddOption:false}:input;
 const mockRelay=async(message,...args)=>{
  // CI 51890189691 demonstrated that the first argument is a Message,
  // not a destination. All later arguments are synthetic metadata only.
  assert.ok(message&&typeof message==="object"&&!Array.isArray(message),"expected synthetic message");
  const metadata=describe(args);
  relayMetadata.push(metadata);
  console.log("GITPLOG_IMAGE_MOCK_RELAY_RAW",JSON.stringify({name,shape,index:relays.length+1,rootKeys:Object.keys(message),fields:describe(message),argTypes:args.map(x=>Array.isArray(x)?"array":typeof x),argKeys:args.map(x=>x&&typeof x==="object"?Object.keys(x).slice(0,40):[]),metadata}));
  const decoded=codec.decode(codec.encode(codec.fromObject(message)).finish());
  relays.push(decoded);
  relayIds.push(args[0]?.messageId);
  console.log("GITPLOG_IMAGE_MOCK_RELAY",JSON.stringify({name,shape,index:relays.length,rootKeys:Object.keys(decoded),fields:describe(decoded),metadata}));
 };
 // The exported signature was observed in CI 51889899886: relay is
 // positional, followed by the optional options object. No real relay exists.
 const options={upload:mockUpload,logger,userJid};
 const args=[jid,poll,mockRelay,options];
 console.log("GITPLOG_DEDICATED_IMAGE_START",name,shape);
 const raw=await helper(...args);
 const message=raw?.message||(raw&&typeof raw==="object"?raw:{});
 console.log("GITPLOG_DEDICATED_IMAGE_RAW",JSON.stringify({name,shape,uploads,rootKeys:Object.keys(message||{}),fields:describe(message)}));
 const decoded=codec.decode(codec.encode(codec.fromObject(message)).finish());
 console.log("GITPLOG_DEDICATED_IMAGE_DECODED",JSON.stringify({name,shape,uploads,rootKeys:Object.keys(decoded),fields:describe(decoded)}));
 const candidates=[decoded,...relays].filter(m=>Object.keys(m||{}).some(k=>/pollCreationMessage/i.test(k)&&m[k]));
 assert.ok(candidates.length>0,"poll not identified in result or captured relays");
 const {key,poll:wire}=locate(candidates[0]);
 const observed={name:wire.name,labels:wire.options?.map(o=>o.optionName),selectableCount:wire.selectableOptionsCount,endTime:Number(wire.endTime),hideParticipantName:wire.hideParticipantName,allowAddOption:wire.allowAddOption};
 console.log("GITPLOG_IMAGE_POLL_SETTINGS",JSON.stringify({name,shape,observed,expectedEndTime:end.getTime(),uploads}));
 // The option schema does not declare an image field; inspect full decoded
 // structure instead of assuming image bytes are embedded in each option.
 const media=[decoded,...relays].flatMap(describe).filter(x=>/image|thumbnail|media|directpath/i.test(x.path)&&!/optionName/i.test(x.path));
 const metadataFields=relayMetadata.flat();
 console.log("GITPLOG_IMAGE_METADATA_SUMMARY",JSON.stringify({name,shape,uploads,relays:relays.length,mediaFields:media,metadataFields}));
 // Metadata can be outside protobuf. Record it separately, without treating
 // arbitrary additional nodes as proof of correct image-option association.
 assert.equal(observed.name,poll.name);
 assert.deepEqual(observed.labels,values.map(v=>typeof v==="string"?v:v.name));
 assert.equal(observed.selectableCount,poll.selectableCount);
 assert.equal(observed.endTime,end.getTime());
 assert.equal(observed.hideParticipantName,poll.hideVoter);assert.equal(observed.allowAddOption,poll.canAddOption);
 assert.equal(uploads,expectedImages.length,"wrong upload count");
 assert.equal(relays.length,1+expectedImages.length,"wrong relay count");
 assert.ok(typeof relayIds[0]==="string"&&relayIds[0].length>0,"missing parent relay id");
 assert.ok(relayIds.every(id=>typeof id==="string"&&id.length>0),"missing relay id");
 assert.equal(new Set(relayIds).size,relayIds.length,"duplicate relay id");
 assert.ok(relays[0][key],"parent poll must precede image messages");
 assert.deepEqual(relays[0][key].options.map(o=>o.optionName),observed.labels);
 assert.ok(wire.options.every(o=>typeof o.optionHash==="string"&&/^[0-9a-f]{64}$/i.test(o.optionHash)),"invalid option hash");
 assert.equal(new Set(wire.options.map(o=>o.optionHash)).size,wire.options.length,"duplicate option hash");
 const imageChecks=relays.slice(1).map((m,i)=>{
  const association=m.messageContextInfo?.messageAssociation;
  assert.equal(association?.associationType,7,"wrong image association type");
  assert.equal(association?.parentMessageKey?.id,relayIds[0],"image linked to another poll");
  assert.equal(association?.parentMessageKey?.remoteJid,jid,"image linked to another chat");
  const image=m.pollCreationOptionImageMessage?.message?.imageMessage;
  assert.ok(image?.fileSha256,"missing image digest");
  assert.equal(Buffer.from(image.fileSha256).toString("hex"),expectedImages[i].digest,"wrong image bytes or order");
  assert.ok(image.jpegThumbnail?.length>0,"missing image thumbnail");
  return {label:expectedImages[i].label,digestMatches:true,parentMatches:true,thumbnailPresent:true};
 });
 console.log("GITPLOG_IMAGE_LINKAGE_CHECK",JSON.stringify({name,images:imageChecks,uniqueOptionHashes:true,relayCount:relays.length,delivery:"not_tested"}));
 console.log("GITPLOG_DEDICATED_IMAGE_OBSERVED",JSON.stringify({name,shape,container:key,uploads,mediaFieldCount:media.length,metadataFieldCount:metadataFields.length,mockRelays:relays.length,association:"parent_and_order_verified",delivery:"not_tested"}));
}
(async()=>{
 try{
  assert.equal(typeof helper,"function","dedicated helper not exported");
  const source=Function.prototype.toString.call(helper);
  const signature=source.slice(0,source.indexOf("=>")>=0?source.indexOf("=>"):source.indexOf("{")).trim();
  const props=[...new Set([...source.matchAll(/\b(?:options|opts|config)\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)/g)].map(m=>m[1]))].sort();
  console.log("GITPLOG_DEDICATED_IMAGE_EXPORT",JSON.stringify({arity:helper.length,parameterIdentifiers:(signature.match(/[A-Za-z_$][\w$]*/g)||[]).slice(0,15),optionPropertyIdentifiers:props}));
  // Probe bounded, synthetic public-call shapes only, without a socket.
  const cases=[["buffer_both",()=>[{name:"Alpha",image:Buffer.from(red)},{name:"Beta",image:Buffer.from(blue)}]],["local_url_both",()=>[{name:"Alpha",image:{url:redPath}},{name:"Beta",image:{url:bluePath}}]],["local_url_mixed",()=>[{name:"Alpha",image:{url:redPath}},"Beta"]],["buffer_swapped",()=>[{name:"Alpha",image:Buffer.from(blue)},{name:"Beta",image:Buffer.from(red)}]],["text_then_image",()=>["Alpha",{name:"Beta",image:Buffer.from(blue)}]],["application_prepared",async()=>{const p=await prepareImagePoll({name:"Synthetic image poll",values:[{name:"Alpha",imageId:"red"},{name:"Beta",imageId:"blue"}],selectableCount:1,hideVoter:true,canAddOption:false},{resolveAsset:async id=>id==="red"?red:blue});return p.poll.values;}],["command_catbox_pipeline",async()=>{
 const parsed=parseAdvancedPollCommand("Synthetic image poll | Alpha :: https://files.catbox.moe/red.png | Beta :: https://files.catbox.moe/blue.png --select 1 --end 1h --hide-voter --no-add-option");
 const requested=[];
 const prepared=await prepareParsedImagePoll(parsed,{current:()=>true,resolveRemote:async url=>{requested.push(url);return url.endsWith("/red.png")?red:blue;}});
 assert.deepEqual(requested,["https://files.catbox.moe/red.png","https://files.catbox.moe/blue.png"]);
 assert.deepEqual(prepared.poll.values.map(v=>v.name),["Alpha","Beta"]);
 assert.equal(prepared.poll.hideVoter,true);assert.equal(prepared.poll.canAddOption,false);
 return prepared.poll;
 }],["command_signed_storage_pipeline",async()=>{
 const url="https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/sign/runner-media-private/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.png?token=synthetic.payload.signature";
 const parsed=parseAdvancedPollCommand("Synthetic image poll | Alpha :: "+url+" | Beta --select 1 --end 1h --hide-voter --no-add-option");
 const prepared=await prepareParsedImagePoll(parsed,{current:()=>true,resolveRemote:async actual=>{assert.equal(actual,url);return red;}});
 assert.ok(Buffer.isBuffer(prepared.poll.values[0].image));assert.deepEqual(prepared.poll.values[0].image,red);
 assert.equal(prepared.poll.values[1],"Beta");
 return prepared.poll;
 }]];
  const outcomes=[];
  for(const [name,make] of cases){
   for(const shape of ["jid_poll"]){
    try{await trial(name,await make(),shape);outcomes.push({name,shape,observed:true});break;}
    catch(e){console.log("GITPLOG_DEDICATED_IMAGE_ERROR",JSON.stringify({name,shape,error:e?.name||"Error",message:String(e?.message||"").slice(0,200),frames:String(e?.stack||"").split("\n").slice(1,5).map(x=>x.trim())}));outcomes.push({name,shape,observed:false});}
   }
  }
  console.log("GITPLOG_DEDICATED_IMAGE_MATRIX",JSON.stringify(outcomes));
  assert.equal(outcomes.filter(x=>x.observed).length,cases.length,"not every image linkage scenario passed");
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error("GITPLOG_DEDICATED_IMAGE_FAILED",String(e?.message||"").slice(0,200));process.exitCode=1;});
