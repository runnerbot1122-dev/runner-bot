"use strict";
// Dedicated isolated development host only. Never start on the WhatsApp host.
const https=require("node:https");
const fs=require("node:fs");
const {createProtocol}=require("../src/utils/aiWorkerProtocol");
const {normalizeFailure}=require("../src/utils/aiConsoleResult");
const {runConsoleDraft}=require("./ai-console-runner");
const MAX_BODY=131072;
function createWorkerServer({key,tls,runDraft=runConsoleDraft}={}){
    if(!tls?.key||!tls?.cert||typeof runDraft!=="function")throw Error("invalid_worker_configuration");
    const protocol=createProtocol({key});
    let active=false,reading=0;
    const server=https.createServer({key:tls.key,cert:tls.cert,minVersion:"TLSv1.2",requestTimeout:10000,headersTimeout:5000,keepAliveTimeout:1000},(req,res)=>{
        const send=(code,body)=>{
            if(res.destroyed||res.writableEnded)return;
            const data=JSON.stringify(body);
            res.writeHead(code,{"Content-Type":"application/json","Content-Length":Buffer.byteLength(data),"Cache-Control":"no-store","Connection":"close"});
            res.end(data);
        };
        if(req.method!=="POST"||req.url!=="/v1/console"){send(404,{error:"not_found"});return;}
        const length=Number(req.headers["content-length"]);
        if(req.headers["content-type"]!=="application/json"||!Number.isSafeInteger(length)||length<1||length>MAX_BODY||req.headers["transfer-encoding"]){send(400,{error:"invalid_request"});return;}
        if(active||reading>=4){send(503,{error:"busy"});return;}
        reading++;
        let size=0,done=false;const chunks=[];
        const finish=()=>{if(done)return false;done=true;reading--;clearTimeout(timer);return true;};
        const timer=setTimeout(()=>{if(finish())req.destroy();},5000);
        req.on("data",chunk=>{
            size+=chunk.length;
            if(size>MAX_BODY||size>length){if(finish())req.destroy();return;}
            chunks.push(chunk);
        });
        req.once("error",finish);req.once("aborted",finish);req.once("close",finish);
        req.once("end",async()=>{
            if(!finish())return;
            if(size!==length){send(400,{error:"invalid_request"});return;}
            if(active){send(503,{error:"busy"});return;}
            let draft;
            try{draft=protocol.accept(JSON.parse(Buffer.concat(chunks).toString("utf8")));}
            catch{send(403,{error:"invalid_request"});return;}
            active=true;
            try{
                let result;
                try{result=await runDraft(draft);}catch(e){result=normalizeFailure(e);}
                send(200,protocol.respond(draft.id,result));
            }catch{send(503,{error:"runner_unavailable"});}
            finally{active=false;}
        });
    });
    server.maxConnections=16;
    server.maxRequestsPerSocket=1;
    server.setTimeout(50000,socket=>socket.destroy());
    return server;
}
function start(env=process.env){
    if(env.AI_DEV_CONTAINER_RUNNER!=="1"||env.AI_DEV_WORKER_ENABLED!=="1")throw Error("worker_disabled");
    if(!/^[a-f0-9]{64}$/.test(env.BOT_DEV_WORKER_KEY||""))throw Error("invalid_worker_key");
    const host=env.AI_DEV_WORKER_BIND||"127.0.0.1";
    const port=Number(env.AI_DEV_WORKER_PORT||8443);
    if(!Number.isInteger(port)||port<1024||port>65535)throw Error("invalid_port");
    const server=createWorkerServer({key:Buffer.from(env.BOT_DEV_WORKER_KEY,"hex"),tls:{key:fs.readFileSync(env.AI_DEV_WORKER_TLS_KEY_FILE),cert:fs.readFileSync(env.AI_DEV_WORKER_TLS_CERT_FILE)}});
    server.listen(port,host);
    return server;
}
if(require.main===module){try{start();}catch{console.error("Worker configuration invalid or disabled.");process.exitCode=1;}}
module.exports={createWorkerServer,start};
