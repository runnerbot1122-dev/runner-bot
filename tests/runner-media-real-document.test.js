"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {mkdtemp,readFile,rm}=require("node:fs/promises");
const {tmpdir}=require("node:os");
const {join}=require("node:path");
const {createHash}=require("node:crypto");
const http=require("node:http");
const {createClient}=require("../src/utils/runnerMediaClient");
const {createFlow}=require("../src/utils/runnerMediaFlow");
const {readExternalMp3}=require("../src/utils/playSaveTube");
const sendNYXMedia=require("../src/utils/sendNYXMedia");
const run=promisify(execFile);
test("real authorized MP3: catalog, button, HTTP integrity, Baileys document and replay protection",async t=>{
 const dir=await mkdtemp(join(tmpdir(),"runner-real-mp3-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,"fixture.mp3");
 await run("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","sine=frequency=440:duration=3","-c:a","libmp3lame","-b:a","128k",path]);
 await run("ffmpeg",["-nostdin","-v","error","-xerror","-i",path,"-f","null","-"]);
 const verified=await readExternalMp3(path);
 const bytes=await readFile(path);
 assert.deepEqual(verified.buffer,bytes);
 const sha=createHash("sha256").update(bytes).digest("hex");
 const id="local-library:"+sha;
 const job="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
 const key="fixture-only-"+"x".repeat(32);
 const title="Runner Audio Fixture";
 let posts=0,downloads=0,uploads=0;
 const s=http.createServer(async(req,res)=>{
   if(req.headers["x-api-key"]!==key){res.writeHead(401);return res.end();}
   const json=(status,value)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(value));};
   if(req.url.startsWith("/v1/library?"))return json(200,{results:[{id,title,artist:"Generated tone",formats:["mp3"],duration_ms:3000}]});
   if(req.url==="/v1/media/jobs/library"){
     posts++;let body="";for await(const c of req)body+=c;
     if(JSON.stringify(JSON.parse(body))!==JSON.stringify({trackId:id,format:"mp3"}))return json(400,{});
     return json(202,{job:{id:job,format:"mp3",state:"completed",result:{available:true}}});
   }
   if(req.url==="/v1/media/jobs/"+job+"/download"){
     downloads++;res.writeHead(200,{"content-type":"audio/mpeg","content-length":bytes.length,"x-content-sha256":sha});return res.end(bytes);
   }
   return json(404,{});
 });
 await new Promise(r=>s.listen(0,"127.0.0.1",r));
 t.after(()=>new Promise(r=>s.close(r)));
 const client=createClient({url:"http://127.0.0.1:"+s.address().port,key});
 const flow=createFlow({clientFactory:()=>client,saveTubeEnabled:false});
 const relayed=[],replies=[];
 const chat="5511999999999@s.whatsapp.net";
 const sock={
   waUploadToServer:async()=>{uploads++;return {mediaUrl:"https://example.invalid/fixture",directPath:"/fixture"};},
   relayMessage:async(to,message,opts)=>{relayed.push({to,message,opts});}
 };
 const ctx={chat,sender:chat,sock,sessionId:"test",prefix:"7",args:["Runner","Audio","Fixture"],replyNYX:async text=>replies.push(text)};
 let token;
 await flow.search(ctx,async(_,track,types,t)=>{assert.equal(track.id,id);assert.deepEqual(types,["audio","document"]);token=t;});
 assert.ok(token);assert.equal(posts,0);
 const pick={...ctx,args:["document",token]};
 await flow.choose(pick,sendNYXMedia);
 assert.equal(relayed.length,1,JSON.stringify(replies));
 assert.equal(uploads,1);assert.equal(posts,1);assert.equal(downloads,1);
 const out=relayed[0];
 assert.equal(out.to,chat);
 const doc=out.message.documentMessage||out.message.documentWithCaptionMessage?.message?.documentMessage;
 assert.ok(doc,"Baileys must emit a document message");
 assert.equal(doc.mimetype,"audio/mpeg");
 assert.equal(doc.fileName,title+".mp3");
 assert.equal(Number(doc.fileLength),bytes.length);
 assert.equal(Buffer.from(doc.fileSha256).toString("hex"),sha);
 await flow.choose(pick,sendNYXMedia);
 assert.equal(relayed.length,1);assert.equal(downloads,1);
 console.log("verified bytes="+bytes.length+" sha256="+sha+" relay="+relayed.length+" codec=mp3");
});
