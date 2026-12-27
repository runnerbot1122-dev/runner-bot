"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {isAdvancedPollCommand,parseAdvancedPollCommand,previewAdvancedPoll}=require("../src/utils/gitplogPollCommand");
const now=()=>Date.parse("2026-01-01T00:00:00Z");
test("legacy syntax remains separate from explicit advanced mode",()=>{
 assert.equal(isAdvancedPollCommand("Café? | A | B"),false);
 assert.equal(isAdvancedPollCommand("avançada Café? | A | B"),true);
});
test("advanced settings and explicit false are preserved",()=>{
 assert.deepEqual(parseAdvancedPollCommand("avancada Qual? | A | B --end 1h --select=1 --show-voter --no-add-option",{now}),{name:"Qual?",values:["A","B"],selectableCount:1,endDate:"2026-01-01T01:00:00.000Z",hideVoter:false,canAddOption:false});
});
test("multiple selection and local image references preserve option order",()=>{
 const r=parseAdvancedPollCommand("advanced multi Qual? | A :: asset:red | B --hide-voter --can-add-option",{now});
 assert.deepEqual(r,{name:"Qual?",values:[{name:"A",imageId:"red"},"B"],selectableCount:0,hideVoter:true,canAddOption:true});
});
test("rejects unknown repeated contradictory flags and invalid dates",()=>{
 for(const tail of ["--foo","--hide-voter --show-voter","--select 3","--end 8d","--end 2026-02-30T00:00:00Z","--end yesterday","--can-add-option=maybe","--select","--end 0m"]){
  assert.throws(()=>parseAdvancedPollCommand("avancada Q | A | B "+tail,{now}),undefined,tail);
 }
});
test("rejects invalid URL, path, missing options and duplicate labels",()=>{
 for(const body of ["Q | A :: https://example.invalid/a.png | B","Q | A :: asset:../a | B","Q | A | ","Q | A | a"]){
  assert.throws(()=>parseAdvancedPollCommand("avancada "+body,{now}));
 }
});
test("canonical UTC date accepted",()=>{
 for(const value of ["2026-01-02T00:00:00Z","2026-01-02T00:00:00.123Z"]){
  assert.equal(parseAdvancedPollCommand("avancada Q | A | B --end "+value,{now}).endDate,new Date(value).toISOString());
 }
});
test("read-only preview never calls socket and is restricted to authorized direct requests",()=>{
 let sends=0;
 const ctx={chat:"123@s.whatsapp.net",message:{key:{remoteJid:"123@s.whatsapp.net",fromMe:false}},sock:{sendMessage(){sends++;}}};
 const s="avancada Q | A :: asset:red | B --hide-voter --end 1h";
 assert.match(previewAdvancedPoll(ctx,s,{authorize:()=>true,now}),/Nenhuma enquete enviada/);
 assert.match(previewAdvancedPoll(ctx,s,{authorize:()=>true,now}),/imagem: red/);
 assert.match(previewAdvancedPoll(ctx,s,{authorize:()=>false,now}),/dono autorizado/);
 assert.match(previewAdvancedPoll({...ctx,isInternal:true},s,{authorize:()=>true,now}),/dono autorizado/);
 assert.equal(sends,0);
});

const {previewLocalPoll}=require("../src/utils/gitplogPollCommand");
const {resolvePollAsset,listPollAssets}=require("../src/utils/gitplogPollAssets");
const localCtx={chat:"123@s.whatsapp.net",message:{key:{remoteJid:"123@s.whatsapp.net",fromMe:false}}};
test("local catalog resolves only explicitly listed repository images",async()=>{
 assert.ok(listPollAssets().includes("menu-principal"));
 const b=await resolvePollAsset("menu-principal");
 assert.ok(b.length>16&&b.length<=2*1024*1024);
 await assert.rejects(resolvePollAsset("../principal.jpg"),/poll_asset_unavailable/);
 await assert.rejects(resolvePollAsset("https://example.invalid/a.jpg"),/poll_asset_unavailable/);
});
test("catalog and prepared preview validate real local assets without sending",async()=>{
 const o={authorize:()=>true,now};
 assert.match(await previewLocalPoll(localCtx,"avancada imagens",o),/asset:menu-principal/);
 const s=await previewLocalPoll(localCtx,"avancada Q | A :: asset:menu-principal | B :: asset:menu-rank --end 1h",o);
 assert.match(s,/2 imagem\(ns\) local\(is\) verificadas/);
 assert.match(s,/Nenhuma enquete enviada/);
});
test("unknown image IDs and unauthorized contexts never invoke resolver",async()=>{
 let calls=0;const resolveAsset=async()=>{calls++;throw Error("unexpected");};
 assert.match(await previewLocalPoll(localCtx,"avancada Q | A :: asset:unknown | B",{authorize:()=>true,now,resolveAsset}),/indisponível/);
 assert.match(await previewLocalPoll(localCtx,"avancada Q | A :: asset:menu-principal | B",{authorize:()=>false,now,resolveAsset}),/dono autorizado/);
 assert.equal(calls,0);
});
test("rejects conflicting multi and selection declarations",()=>{
 for(const s of ["avancada multi Q | A | B --select 1","avancada Q | A | B --multi --select 1"]){
  assert.throws(()=>parseAdvancedPollCommand(s,{now}),/duplicate_poll_flag/);
 }
});

test("CODY-style direct syntax and Catbox image URLs work without advanced keyword",async()=>{
 const s="Qual? | A :: https://files.catbox.moe/test.jpg | B :: asset:menu-rank --select 1 --end 1h --hide-voter --no-add-option";
 assert.equal(isAdvancedPollCommand(s),true);
 const p=parseAdvancedPollCommand(s,{now});
 assert.equal(p.values[0].imageUrl,"https://files.catbox.moe/test.jpg");
 assert.equal(p.values[1].imageId,"menu-rank");
 assert.equal(p.hideVoter,true);assert.equal(p.canAddOption,false);
 const bytes=await resolvePollAsset("menu-principal");
 let remoteCalls=0;
 const out=await previewLocalPoll(localCtx,s,{authorize:()=>true,now,resolveRemote:async url=>{assert.equal(url,p.values[0].imageUrl);remoteCalls++;return bytes;}});
 assert.equal(remoteCalls,1);assert.match(out,/1 externa\(s\) verificadas/);assert.match(out,/Nenhuma enquete enviada/);
});
test("rejects unsafe URL forms and never downloads for unauthorized requests",async()=>{
 for(const u of ["http://files.catbox.moe/a.jpg","https://localhost/a.jpg","https://127.0.0.1/a.jpg","https://user:pass@files.catbox.moe/a.jpg","https://files.catbox.moe:444/a.jpg","file:///tmp/a.jpg"]){
  assert.throws(()=>parseAdvancedPollCommand("Q | A :: "+u+" | B",{now}));
 }
 let calls=0;
 await previewLocalPoll(localCtx,"Q | A :: https://files.catbox.moe/a.jpg | B",{authorize:()=>false,now,resolveRemote:async()=>{calls++;}});
 assert.equal(calls,0);
});

test("shared preparation rejects scope changes before resolving remaining URLs",async()=>{
 const {prepareParsedImagePoll}=require("../src/utils/gitplogPollInput");
 const bytes=await resolvePollAsset("menu-principal");
 const parsed=parseAdvancedPollCommand("Q | A :: https://files.catbox.moe/a.jpg | B :: https://files.catbox.moe/b.jpg --end 1h",{now});
 let current=true,calls=0;
 await assert.rejects(prepareParsedImagePoll(parsed,{now,current:()=>current,resolveRemote:async()=>{calls++;current=false;return bytes;}}),/poll_asset_unavailable/);
 assert.equal(calls,1);
 await assert.rejects(prepareParsedImagePoll(parsed,{now,resolveRemote:async()=>{calls++;return bytes;}}),/poll_asset_unavailable/);
 assert.equal(calls,1);
});

test("advanced command handler preserves preview and never retries uncertain submission",async()=>{
 const {handleAdvancedPoll}=require("../src/utils/gitplogPollCommand");
 let previews=0,submissions=0;
 const preview=async()=>{previews++;return "preview";};
 const text="Q | A | B --end 1h";
 const blocked={commandAvailable:()=>false,prepareCommand:async()=>{throw Error("must not prepare");}};
 assert.deepEqual(await handleAdvancedPoll(localCtx,text,{registry:blocked,preview,now}),{text:"preview"});
 const enabled={commandAvailable:()=>true,prepareCommand:async()=>async()=>{submissions++;throw Error("uncertain");}};
 const r=await handleAdvancedPoll(localCtx,text,{registry:enabled,preview,now});
 assert.equal(r.status,"submission_uncertain");assert.equal(submissions,1);assert.equal(previews,1);
 const ok={commandAvailable:()=>true,prepareCommand:async()=>async()=>({key:{id:"synthetic"}})};
 assert.deepEqual(await handleAdvancedPoll(localCtx,text,{registry:ok,preview,now}),{status:"submitted_unverified",result:{key:{id:"synthetic"}}});
});

test("ordinary command selects official path only for official context; unbound candidate cannot submit",async()=>{
 const {handleBasicPoll}=require("../src/utils/gitplogPollCommand");
 const ctx={...localCtx,sessionId:"main",sock:{}};
 const input={name:"Q",values:["A","B"],selectableCount:1};
 const registry={has:()=>false,commandAvailable(){throw Error("must not check");},prepare(){throw Error("must not prepare");}};
 assert.equal(await handleBasicPoll(ctx,input,{registry,env:{},now}),null);
 assert.match((await handleBasicPoll({...ctx,sessionId:"gitplog-candidate"},input,{registry,env:{},now})).text,/indisponíveis/);
 assert.match((await handleBasicPoll(ctx,input,{registry,env:{RUNNER_SDK:"gitplog"},now})).text,/indisponíveis/);
});
test("bound ordinary candidate uses verified preparation, approval recheck and no retry",async()=>{
 const {handleBasicPoll}=require("../src/utils/gitplogPollCommand");
 const ctx={...localCtx,sessionId:"gitplog-candidate",sock:{}};
 const input={name:"Q",values:["A","B"],selectableCount:1};let approvals=true,preparations=0,sends=0;
 const registry={has:s=>s===ctx.sock,commandAvailable:()=>approvals,prepare:async(c,p)=>{assert.equal(c,ctx);assert.deepEqual(p,input);preparations++;return async()=>{sends++;throw Error("uncertain");};}};
 const opts={registry,env:{RUNNER_SDK:"gitplog"},now};
 approvals=false;assert.match((await handleBasicPoll(ctx,input,opts)).text,/indisponíveis/);
 assert.equal(preparations,0);approvals=true;
 assert.equal((await handleBasicPoll(ctx,input,opts)).status,"submission_uncertain");
 assert.equal(sends,1);
 registry.prepare=async()=>{approvals=false;return async()=>{sends++;};};
 assert.match((await handleBasicPoll(ctx,input,opts)).text,/Nenhuma enquete enviada/);
 assert.equal(sends,1);
});
