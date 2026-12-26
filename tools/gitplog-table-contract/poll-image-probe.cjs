"use strict";
// Synthetic local PNGs and an in-memory mock upload. Never contact a host or
// create a socket. This tests generator/codec retention, not media delivery.
const assert=require("node:assert/strict");
const zlib=require("node:zlib");
const crypto=require("node:crypto");
const sdk=require("gitplog");
const codec=sdk.proto.Message;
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
const cases=[
 ["mixed",()=>[{name:"Alpha",image:Buffer.from(red)},"Beta"],[true,false]],
 ["two_images",()=>[{name:"Alpha",image:Buffer.from(red)},{name:"Beta",image:Buffer.from(blue)}],[true,true]]
];
const nonempty=x=>ArrayBuffer.isView(x)?x.byteLength>0:typeof x==="string"?x.length>0:!!x;
function imageFields(option){
 const fields=[];
 function visit(value,path,depth){
  if(depth>6||!value||typeof value!=="object"||ArrayBuffer.isView(value))return;
  for(const key of Object.keys(value)){
   const v=value[key],p=path+"."+key;
   if(/image|thumbnail|media|sha256|directpath/i.test(key)&&nonempty(v))fields.push({path:p,type:ArrayBuffer.isView(v)?"bytes":typeof v});
   visit(v,p,depth+1);
  }
 }
 visit(option,"option",0);return fields;
}
function locate(message){
 const keys=Object.keys(message).filter(k=>/^pollCreationMessage(?:V\d+)?$/.test(k)&&message[k]);
 assert.equal(keys.length,1);return message[keys[0]];
}
async function trial(name,makeValues,wanted){
 let uploads=0;
 const mockUpload=async(stream)=>{
  // Some implementations pass a stream, others a path. Never read a path.
  // Consume a supplied stream only; no filesystem or remote destination.
  if(stream&&typeof stream!=="string"&&typeof stream[Symbol.asyncIterator]==="function"){
   let n=0;for await(const part of stream){n+=part.length;if(n>1024*1024)throw Error("MOCK_UPLOAD_SIZE_LIMIT");}
  }
  uploads++;
  return {mediaUrl:"https://example.invalid/synthetic-"+uploads,directPath:"/offline-test/"+uploads};
 };
 const end=new Date(Date.now()+3600000);
 const raw=await sdk.generateWAMessageContent({poll:{name:"Synthetic image poll",values:makeValues(),selectableCount:1,endDate:end,hideVoter:true,canAddOption:false}},{upload:mockUpload});
 const rawPoll=locate(raw),wire=locate(codec.decode(codec.encode(codec.fromObject(raw)).finish()));
 assert.deepEqual(wire.options.map(o=>o.optionName),["Alpha","Beta"]);
 assert.equal(wire.selectableOptionsCount,1);
 assert.equal(Number(wire.endTime),end.getTime());
 assert.equal(wire.hideParticipantName,true);assert.equal(wire.allowAddOption,false);
 const rawFields=rawPoll.options.map(imageFields),decodedFields=wire.options.map(imageFields);
 console.log("GITPLOG_POLL_IMAGE_TRACE",JSON.stringify({name,uploads,rawFields,decodedFields}));
 assert.deepEqual(decodedFields.map(f=>f.length>0),wanted,"image-related fields lost or assigned to wrong option");
 // If both contain image fields, require nonidentical encoded option media
 // after removing the option label. This is structural evidence only.
 if(wanted.every(Boolean)){
  const a={...wire.options[0]},b={...wire.options[1]};delete a.optionName;delete b.optionName;
  assert.notEqual(crypto.createHash("sha256").update(JSON.stringify(a)).digest("hex"),crypto.createHash("sha256").update(JSON.stringify(b)).digest("hex"));
 }
 console.log("GITPLOG_POLL_IMAGE_STRUCTURE_OK",JSON.stringify({name,options:wanted.length,imageOptions:wanted.filter(Boolean).length,mockUploads:uploads,delivery:"not_tested"}));
}
(async()=>{
 assert.equal(typeof sdk.generateWAMessageContent,"function");
 for(const [name,make,wanted] of cases)await trial(name,make,wanted);
 console.log("GITPLOG_POLL_IMAGE_PROBE_COMPLETE");
})().catch(e=>{console.error("GITPLOG_POLL_IMAGE_PROBE_FAILED",JSON.stringify({name:e?.name||"Error",message:String(e?.message||"").slice(0,240)}));process.exitCode=1;});
