"use strict";
const https=require("node:https");
const {createProtocol}=require("./aiWorkerProtocol");
const MAX_BODY=131072;
function createWorkerClient({url,key,ca,timeoutMs=45000}={}){
    if(!Number.isInteger(timeoutMs)||timeoutMs<50||timeoutMs>45000)throw Error("invalid_timeout");
    const endpoint=new URL(url);
    if(endpoint.protocol!=="https:"||endpoint.username||endpoint.password||endpoint.pathname!=="/v1/console"||endpoint.search||endpoint.hash)throw Error("invalid_worker_url");
    const protocol=createProtocol({key});
    let active=false;
    return async function runDraft(draft){
        if(active)throw Error("busy");
        active=true;
        try{
            const {id,wire}=protocol.request(draft);
            const body=JSON.stringify(wire);
            if(Buffer.byteLength(body)>MAX_BODY)throw Error("invalid_draft");
            const response=await new Promise((resolve,reject)=>{
                let timer,req,settled=false;
                function finish(error,value){
                    if(settled)return;
                    settled=true;clearTimeout(timer);
                    if(error){reject(error);req?.destroy();}else resolve(value);
                }
                const fail=()=>finish(Error("runner_unavailable"));
                req=https.request(endpoint,{method:"POST",agent:false,rejectUnauthorized:true,...(ca?{ca}:{}),headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(body)}},res=>{
                    res.once("error",fail);
                    res.once("aborted",fail);
                    res.once("close",()=>{if(!res.complete)fail();});
                    if(res.statusCode!==200||res.headers["content-type"]!=="application/json"){fail();res.destroy();return;}
                    let size=0;const chunks=[];
                    res.on("data",chunk=>{size+=chunk.length;if(size>MAX_BODY){fail();res.destroy();return;}chunks.push(chunk);});
                    res.once("end",()=>{try{finish(null,JSON.parse(Buffer.concat(chunks).toString("utf8")));}catch{fail();}});
                });
                timer=setTimeout(fail,timeoutMs);
                req.once("error",fail);
                req.once("close",()=>{if(!settled)fail();});
                req.end(body);
            });
            const result=protocol.receive(response);
            if(result.id!==id||result.hash!==draft.hash)throw Error("runner_unavailable");
            return result;
        }finally{active=false;}
    };
}
function configuredWorker(env=process.env){
    if(!env.BOT_DEV_WORKER_URL&&!env.BOT_DEV_WORKER_KEY)return undefined;
    if(typeof env.BOT_DEV_WORKER_KEY!=="string"||!/^[a-f0-9]{64}$/.test(env.BOT_DEV_WORKER_KEY))throw Error("invalid_worker_key");
    return createWorkerClient({url:env.BOT_DEV_WORKER_URL,key:Buffer.from(env.BOT_DEV_WORKER_KEY,"hex")});
}
module.exports={createWorkerClient,configuredWorker};
