"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const https=require("node:https");
const {execFileSync}=require("node:child_process");
const {createWorkerClient,configuredWorker}=require("../src/utils/aiWorkerClient");
const {createWorkerServer}=require("../scripts/ai-worker-server");
const {createProtocol}=require("../src/utils/aiWorkerProtocol");
const {createConsoleRouter}=require("../src/utils/aiConsoleRouter");
const key=Buffer.alloc(32,7);
function draft(language,source){return {language,source,hash:crypto.createHash("sha256").update(source).digest("hex")};}
async function fixture(runDraft,fn){
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),"worker-tls-test-"));
    let server;
    try{
        const k=path.join(dir,"key.pem"),c=path.join(dir,"cert.pem");
        execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1","-keyout",k,"-out",c],{stdio:"ignore"});
        const tls={key:await fs.readFile(k),cert:await fs.readFile(c)};
        server=createWorkerServer({key,tls,...(runDraft?{runDraft}:{})});
        await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
        await fn("https://127.0.0.1:"+server.address().port+"/v1/console",tls.cert);
    }finally{if(server)await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{recursive:true,force:true});}
}
function post(url,ca,wire){return new Promise((resolve,reject)=>{
    const body=JSON.stringify(wire);
    const req=https.request(url,{ca,agent:false,method:"POST",headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(body)}},res=>{res.resume();res.on("end",()=>resolve(res.statusCode));});
    req.on("error",reject);req.end(body);
});}
test("configuration rejects insecure or noncanonical endpoint and invalid key",()=>{
    assert.equal(configuredWorker({}),undefined);
    for(const url of ["http://localhost/v1/console","https://user:pass@localhost/v1/console","https://localhost/other","https://localhost/v1/console?x=1"])assert.throws(()=>createWorkerClient({url,key}));
    assert.throws(()=>configuredWorker({BOT_DEV_WORKER_URL:"https://localhost/v1/console",BOT_DEV_WORKER_KEY:"bad"}),/invalid_worker_key/);
});
test("TLS client checks server certificate and worker rejects signatures and replays",{timeout:15000},async()=>{
    let calls=0;
    await fixture(async()=>{calls++;return {status:"passed",exitCode:0,output:"fixture"};},async(url,ca)=>{
        const d=draft("javascript","console.log(5)");
        await assert.rejects(createWorkerClient({url,key})(d));
        await assert.rejects(createWorkerClient({url,key:Buffer.alloc(32,8),ca,timeoutMs:2000})(d));
        assert.equal(calls,0);
        const r=await createWorkerClient({url,key,ca})(d);
        assert.equal(r.output,"fixture");assert.equal(r.hash,d.hash);assert.equal(calls,1);
        const {wire}=createProtocol({key}).request(d);
        assert.equal(await post(url,ca,wire),200);
        assert.equal(await post(url,ca,wire),403);
        assert.equal(calls,2);
    });
});
test("group console confirmation traverses real TLS transport to Docker",{timeout:110000,skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1"},async()=>{
    await fixture(undefined,async(url,ca)=>{
        const router=createConsoleRouter({enabled:true,runDraft:createWorkerClient({url,key,ca})});
        const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";let seq=0;
        const ctx=text=>({chat,sender,sessionId:"transport-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text});
        try{
            for(const [runtime,source,expected] of [["js","$ console.log(2+3)",/# 5/],["py","~ print(2+3)",/\b5\b/]]){
                assert.match((await router.handle(ctx("7console "+runtime+" on"))).text,/on/);
                const p=await router.handle(ctx(source));
                const id=/confirmar ([a-f0-9]{32})/.exec(p.text)[1];
                const result=await router.handle(ctx("confirmar "+id));
                assert.match(result.text,/Execução concluída/);assert.match(result.text,expected);
            }
        }finally{await router.handle(ctx("7console close"));}
    });
});

test("client deadline rejects even when authenticated worker has not completed",{timeout:10000},async()=>{
    let release,started;
    const gate=new Promise(resolve=>{release=resolve;});
    const entered=new Promise(resolve=>{started=resolve;});
    await fixture(async()=>{started();await gate;return {status:"passed",exitCode:0,output:"late"};},async(url,ca)=>{
        const run=createWorkerClient({url,key,ca,timeoutMs:1000});
        const call=run(draft("javascript","console.log(5)"));
        const rejection=assert.rejects(call,/runner_unavailable/);
        try{await rejection;}
        finally{release();}
        await entered;
    });
});

test("owner-defined command cases traverse authenticated TLS to the isolated worker",{timeout:90000,skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1"},async()=>{
    const {testCommand}=require("../src/utils/aiCommandTest");
    await fixture(undefined,async(url,ca)=>{
        const client=createWorkerClient({url,key,ca});
        const source='module.exports={name:"echo",execute:async ctx=>{await ctx.reply(ctx.args[0]);}};';
        const cases=[{args:["ok"],expected:"ok"}];
        const result=await testCommand(source,cases,client);
        assert.equal(result.status,"passed",result.output);
        assert.equal(result.caseCount,1);
        assert.equal(result.complete,false);
    });
});

test("compact async JavaScript crosses authenticated transport after owner confirmation",{timeout:60000,skip:process.env.AI_DEV_CONTAINER_RUNNER!=="1"},async()=>{
    await fixture(undefined,async(url,ca)=>{
        const router=createConsoleRouter({enabled:true,runDraft:createWorkerClient({url,key,ca})});
        const chat="123456-123456@g.us",sender="12345678901@s.whatsapp.net";let seq=0;
        const ctx=text=>({chat,sender,sessionId:"async-transport-test",isOwner:true,isGroup:true,prefix:"7",message:{key:{id:String(++seq),remoteJid:chat,participant:sender,fromMe:false}},text});
        try{
            await router.handle(ctx("7console js on"));
            const p=await router.handle(ctx("$const x=await Promise.resolve(21);return x*2;"));
            const id=/confirmar ([a-f0-9]{32})/.exec(p.text)[1];
            const r=await router.handle(ctx("confirmar "+id));
            assert.match(r.text,/Execução concluída/);
            assert.match(r.text,/# 42/);
        }finally{await router.handle(ctx("7console close"));}
    });
});
