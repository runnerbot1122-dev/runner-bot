"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createProviderFlow}=require("../src/utils/runnerMediaFlow");
const {createCatalogMedia}=require("../src/utils/runnerBtchMediaContract");
const item={id:"original-fixture",duration_ms:2000,downloadAndRedistribute:true,metadata:{status:true,title:"Faixa original",author:"Autor fixture"}};
function ctx(){return {chat:"fixture@g.us",sender:"owner",sock:{},sessionId:"fixture",prefix:"7",args:["Faixa original"],replyNYX:async()=>{},message:{}};}
test("provider change leaves existing button identifiers, group and private flow unchanged",async()=>{
 let reads=0;
 const provider=createCatalogMedia({searchCatalog:async q=>{assert.equal(q,"Faixa original");return [item];},lookupAsset:async id=>{assert.equal(id,item.id);return item;},readApprovedAudio:async()=>{reads++;return Buffer.from("OggSfixture");}});
 const flow=createProviderFlow(provider);
 for(const chat of ["fixture@g.us","fixture@s.whatsapp.net"]){
  const c={...ctx(),chat};
  let token;const sent=[];
  await flow.search(c,async(_,track,types,t)=>{assert.equal(track.title,item.metadata.title);assert.deepEqual(types,["audio","document"]);token=t;});
  assert.equal(typeof token,"string");
  await flow.choose({...c,args:["audio",token]},async(_,dest,payload)=>{assert.equal(dest,chat);sent.push(payload);});
  await flow.choose({...c,args:["audio",token]},async()=>assert.fail("duplicate"));
  assert.equal(sent.length,1);
  assert.equal(sent[0].mimetype,"audio/ogg; codecs=opus");
 }
 assert.equal(reads,2);
});
test("provider initialization rejects incomplete providers",()=>{
 assert.throws(()=>createProviderFlow({searchTracks:async()=>[]}),{code:"PLAY_API_CONFIG_INVALID"});
});
test("provider denial is propagated without automatic fallback",async()=>{
 let calls=0,token;const c=ctx(),replies=[];c.replyNYX=async x=>replies.push(x);
 const provider={searchTracks:async()=>[{videoId:"fixture",title:"Original",link:"approved-media:fixture"}],downloadTrack:async()=>{calls++;throw Object.assign(Error("denied"),{code:"PLAY_PROVIDER_REFUSED"});}};
 const flow=createProviderFlow(provider,{logger:{warn(){}}});
 await flow.search(c,async(_,__,___,t)=>{token=t;});
 await flow.choose({...c,args:["document",token]},async()=>assert.fail("denied"));
 assert.equal(calls,1);assert.ok(replies.length>0);
});
