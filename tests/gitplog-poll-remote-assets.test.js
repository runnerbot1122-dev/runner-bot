"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {EventEmitter}=require("node:events");
const {publicIPv4,normalizeRemoteImageUrl,fetchRemotePollAsset}=require("../src/utils/gitplogPollRemoteAssets");
const jpeg=Buffer.from([255,216,255,...Array(16).fill(1),255,217]);
function mockRequest(responses,calls){
 return (url,opts,cb)=>{
  const req=new EventEmitter();req.destroy=()=>{};
  req.end=()=>queueMicrotask(()=>{
   opts.lookup(url.hostname,{all:false},(err,address,family)=>{
    if(err){req.emit("error",err);return;}
    calls.push({host:url.hostname,address,family,server:opts.servername,tls:opts.rejectUnauthorized,agent:opts.agent});
    const item=responses.shift();if(!item){req.emit("error",Error("unexpected request"));return;}
    const res=new EventEmitter();res.destroy=()=>{res.destroyed=true;};res.statusCode=item.status||200;
    res.headers=item.headers||{"content-type":"image/jpeg","content-length":String(jpeg.length)};
    cb(res);
    if(!res.destroyed){res.emit("data",item.bytes||jpeg);if(!res.destroyed)res.emit("end");}
   });
  });
  return req;
 };
}
const publicLookup=async()=>[{address:"93.184.216.34",family:4}];
test("rejects private, shared, reserved, multicast, mapped and loopback addresses",()=>{
 for(const ip of ["0.0.0.0","10.0.0.1","127.0.0.1","169.254.169.254","172.16.0.1","192.168.1.1","100.64.1.1","198.18.0.1","192.0.2.1","198.51.100.1","203.0.113.1","224.0.0.1","::ffff:127.0.0.1"])assert.equal(publicIPv4(ip),false,ip);
 assert.equal(publicIPv4("93.184.216.34"),true);
});
test("pinned connection validates public DNS and retains TLS hostname",async()=>{
 const calls=[];
 const data=await fetchRemotePollAsset("https://files.catbox.moe/a.jpg",{lookup:publicLookup,request:mockRequest([{}],calls)});
 assert.deepEqual(data,jpeg);
 assert.deepEqual(calls,[{host:"files.catbox.moe",address:"93.184.216.34",family:4,server:"files.catbox.moe",tls:true,agent:false}]);
});
test("mixed DNS answers fail before connection and redirects revalidate",async()=>{
 const calls=[];
 await assert.rejects(fetchRemotePollAsset("https://files.catbox.moe/a.jpg",{lookup:async()=>[{address:"93.184.216.34",family:4},{address:"10.0.0.1",family:4}],request:mockRequest([],calls)}));
 assert.equal(calls.length,0);
 await assert.rejects(fetchRemotePollAsset("https://files.catbox.moe/a.jpg",{lookup:publicLookup,request:mockRequest([{status:302,headers:{location:"https://127.0.0.1/private"}}],calls)}));
 assert.equal(calls.length,1);
});
test("rejects oversized, wrong MIME, wrong signature and compressed bodies",async()=>{
 for(const item of [{headers:{"content-type":"image/jpeg","content-length":"2097153"}},{headers:{"content-type":"text/html"}},{headers:{"content-type":"image/jpeg"},bytes:Buffer.alloc(32)},{headers:{"content-type":"image/jpeg","content-encoding":"gzip"}}]){
  await assert.rejects(fetchRemotePollAsset("https://files.catbox.moe/a.jpg",{lookup:publicLookup,request:mockRequest([item],[])}));
 }
});
