"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {prepareImagePoll}=require("../src/utils/gitplogPollImages");
const now=()=>Date.parse("2026-01-01T00:00:00Z");
const base={name:"Teste",values:[{name:" A ",imageId:"red"},"B"],selectableCount:1,endDate:"2026-01-01T01:00:00.000Z",hideVoter:true,canAddOption:false};
// Signature-only synthetic PNG fixtures; no assertion of image decoding.
const png=()=>Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13]),Buffer.from("IHDR"),Buffer.alloc(17)]);
test("keeps labels, order, date and explicit settings with a local image asset",async()=>{
 const image=png(),calls=[];
 const result=await prepareImagePoll(base,{resolveAsset:async id=>{calls.push(id);return image;},now});
 assert.deepEqual(calls,["red"]);
 assert.deepEqual(result,{poll:{...base,values:[{name:"A",image}, "B"],endDate:new Date(base.endDate)}});
 assert.notEqual(result.poll.values[0].image,image);
});
test("rejects raw URLs and paths before resolving any asset",async()=>{
 let calls=0;
 for(const item of [{name:"A",imageId:"https://example.invalid/a.png"},{name:"A",imageId:"../a.png"},{name:"A",image:{url:"https://example.invalid/a.png"}}]){
  await assert.rejects(prepareImagePoll({...base,values:[item,"B"]},{resolveAsset:async()=>{calls++;return png();},now}));
 }
 assert.equal(calls,0);
});
test("rejects invalid media and duplicate labels without a send",async()=>{
 await assert.rejects(prepareImagePoll(base,{resolveAsset:async()=>Buffer.from("not an image"),now}),/invalid_poll_image/);
 await assert.rejects(prepareImagePoll({...base,values:[{name:"A",imageId:"red"},"a"]},{resolveAsset:async()=>png(),now}),/duplicate_options/);
});
test("two images remain independently associated and copied",async()=>{
 const a=png(),b=png();b[20]=1;
 const out=await prepareImagePoll({...base,values:[{name:"A",imageId:"red"},{name:"B",imageId:"blue"}]},{resolveAsset:async id=>id==="red"?a:b,now});
 assert.deepEqual(out.poll.values.map(x=>x.name),["A","B"]);
 assert.deepEqual(out.poll.values.map(x=>x.image),[a,b]);
 a[20]=99;assert.equal(out.poll.values[0].image[20],0);
});
test("rejects expired polls and oversized media",async()=>{
 await assert.rejects(prepareImagePoll(base,{resolveAsset:async()=>png(),now:()=>Date.parse(base.endDate)}),/invalid_poll_expiry/);
 await assert.rejects(prepareImagePoll(base,{resolveAsset:async()=>Buffer.alloc(2*1024*1024+1),now}),/invalid_poll_image/);
});
