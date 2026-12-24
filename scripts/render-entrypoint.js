"use strict";
const http=require("node:http");
function readMode(env=process.env){
    const mode=env.RUNNER_RENDER_MODE||"preflight";
    if(mode!=="preflight"&&mode!=="live")throw Error("RENDER_MODE_INVALID");
    if(mode==="live"&&env.RUNNER_AUTH_STORE!=="supabase"){
        const localConsole=env.RUNNER_HOST==="latamhost"&&env.RUNNER_AUTH_STORE==="local"&&env.RUNNER_SETTINGS_STORE==="supabase";
        if(!localConsole)throw Error("RENDER_REMOTE_AUTH_REQUIRED");
        require("../src/core/settingsStoragePath").settingsMode(env);
    }
    return mode;
}
function readPort(env=process.env){
    const port=Number(env.PORT||10000);
    if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error("RENDER_PORT_INVALID");
    return port;
}
async function verifySettings({vault,namespace,storageDir,readSnapshot,restoreSnapshot}){
    const row=await vault.read(namespace);
    if(!row)throw Error("SETTINGS_SNAPSHOT_MISSING");
    restoreSnapshot(storageDir,row.bytes);
    if(!readSnapshot(storageDir).equals(row.bytes))throw Error("SETTINGS_VERIFICATION_FAILED");
    return {revision:row.revision};
}
async function verifyConfiguredSettings(){
    const {mkdtemp,rm}=require("node:fs/promises");
    const path=require("node:path"),os=require("node:os");
    const {settingsMode}=require("../src/core/settingsStoragePath");
    const {createSessionVault}=require("../src/utils/sessionVault");
    const {readSnapshot,restoreSnapshot}=require("../src/core/settingsVaultRuntime");
    const remote=settingsMode();
    if(!remote)throw Error("RENDER_REMOTE_AUTH_REQUIRED");
    const storageDir=await mkdtemp(path.join(os.tmpdir(),"runner-preflight-"));
    try{
        return await verifySettings({vault:createSessionVault(),namespace:remote.namespace,storageDir,readSnapshot,restoreSnapshot});
    }finally{await rm(storageDir,{recursive:true,force:true});}
}
function createHostHealthServer({mode="preflight",isReady=()=>false}={}){
    return http.createServer((req,res)=>{
        const path=String(req.url||"").split("?")[0];
        const known=path==="/api/health"||path==="/api/ready";
        const allowed=req.method==="GET"||req.method==="HEAD";
        let ready=false;
        if(mode==="live"&&known&&allowed&&path==="/api/ready"){
            try{ready=isReady()===true;}catch{}
        }
        const status=!known?404:!allowed?405:path==="/api/health"||ready?200:503;
        const body=JSON.stringify({status:status===200?"ok":status===503?"not_ready":"error",mode});
        res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Length":Buffer.byteLength(body)});
        res.end(req.method==="HEAD"?undefined:body);
    });
}
function createPreflightServer(){return createHostHealthServer();}
async function main(){
    if(readMode()==="live"){
        if(process.env.RUNNER_AUTH_STORE==="local"&&(!process.stdin.isTTY||!process.stdout.isTTY))throw Error("LOCAL_CONSOLE_REQUIRED");
        require("../index");
        return;
    }
    if(require("../src/core/settingsStoragePath").settingsMode()){
        await verifyConfiguredSettings();
        console.log("[RENDER] Settings snapshot restoration verified; no production writes.");
    }
    const server=createPreflightServer();
    server.listen(readPort(),"0.0.0.0",()=>console.log("[RENDER] Preflight online; WhatsApp disabled."));
    let stopping=false;
    const shutdown=()=>{
        if(stopping)return;
        stopping=true;
        const timeout=setTimeout(()=>process.exit(1),5000);
        timeout.unref();
        server.close(()=>{clearTimeout(timeout);process.exit(0);});
        server.closeIdleConnections?.();
    };
    process.on("SIGTERM",shutdown);
    process.on("SIGINT",shutdown);
}
if(require.main===module){
    main().catch(()=>{console.error("[RENDER] Startup or settings verification failed.");process.exit(1);});
}
module.exports={readMode,readPort,createPreflightServer,createHostHealthServer,verifySettings};
