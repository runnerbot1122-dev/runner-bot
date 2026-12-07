"use strict";
// Manual, interactive, isolated acceptance. Never launched by CI or bot startup.
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const readline=require("node:readline/promises");
const {runAcceptance,acceptanceConfig}=require("../src/utils/aiPollAcceptanceRunner");
function checkInvocation(argv,env,stdin,stdout){
    if(argv.length!==1||argv[0]!=="--isolated-test"||env.CI||env.RAILWAY_PROJECT_ID||env.RAILWAY_SERVICE_ID||!stdin.isTTY||!stdout.isTTY)throw Error("interactive_test_terminal_required");
}
function deadline(promise,ms){
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),ms);})]).finally(()=>clearTimeout(timer));
}
async function connectFresh(baileys,getMessage,{showQR,report,signal}){
    const root=await fs.mkdtemp(path.join(os.tmpdir(),"runner-poll-acceptance-"));
    let sock,saveQueue=Promise.resolve(),open=false,closed=false;
    const close=async()=>{
        if(closed)return;
        closed=true;
        try{
            if(sock&&open)try{await deadline(Promise.resolve(sock.logout()),5000);}catch{report("Não foi possível confirmar a desvinculação automática.");}
            try{sock?.end(undefined);}catch{}
            await deadline(saveQueue,5000).catch(()=>{});
        }finally{
            open=false;
            await fs.rm(root,{recursive:true,force:true});
        }
    };
    try{
        await fs.chmod(root,0o700);
        const auth=await baileys.useMultiFileAuthState(root);
        const logger=require("pino")({level:"silent"});
        for(let attempt=0;attempt<2;attempt++){
            if(signal.aborted)throw Error("cancelled");
            sock=baileys.default({auth:auth.state,logger,getMessage,markOnlineOnConnect:false,syncFullHistory:false,
                connectTimeoutMs:30000,defaultQueryTimeoutMs:15000,printQRInTerminal:false});
            sock.ev.on("creds.update",()=>{saveQueue=saveQueue.then(()=>auth.saveCreds());saveQueue.catch(()=>{});});
            const result=await deadline(new Promise((resolve,reject)=>{
                const abort=()=>{cleanup();reject(Error("cancelled"));};
                const cleanup=()=>{sock.ev.off("connection.update",update);signal.removeEventListener("abort",abort);};
                const update=u=>{
                    if(u.qr)showQR(u.qr);
                    if(u.connection==="open"){open=true;cleanup();resolve("open");}
                    else if(u.connection==="close"){
                        open=false;cleanup();
                        const code=u.lastDisconnect?.error?.output?.statusCode;
                        resolve(code===baileys.DisconnectReason.restartRequired?"restart":"closed");
                    }
                };
                sock.ev.on("connection.update",update);
                signal.addEventListener("abort",abort,{once:true});
                if(signal.aborted)abort();
            }),120000);
            if(result==="open"){
                sock.ev.on("connection.update",u=>{if(u.connection==="close")open=false;});
                return {socket:sock,isOpen:()=>open&&!signal.aborted,close};
            }
            if(result!=="restart"||attempt!==0)throw Error("connection_not_open");
            await deadline(saveQueue,5000);
            try{sock.end(undefined);}catch{}
        }
        throw Error("connection_not_open");
    }catch(e){await close();throw e;}
}
async function main(){
    checkInvocation(process.argv.slice(2),process.env,process.stdin,process.stdout);
    const abort=new AbortController();
    const rl=readline.createInterface({input:process.stdin,output:process.stdout});
    const stop=()=>abort.abort();
    process.once("SIGINT",stop);
    rl.on("SIGINT",stop);
    const ask=async(prompt,ms=60000)=>{
        const timeout=AbortSignal.timeout(ms);
        try{return (await rl.question(prompt,{signal:AbortSignal.any([abort.signal,timeout])})).trim();}
        catch(e){if(abort.signal.aborted||timeout.aborted)return "";throw e;}
    };
    try{
        console.log("Experimento isolado. NÃO use o número de produção. Use somente duas contas de teste autorizadas, votos fictícios e terminal privado.");
        const account=await ask("Número da conta de teste a vincular (país + DDD + número, só dígitos): ");
        const recipient=await ask("Número da outra conta de teste autorizada: ");
        acceptanceConfig(account,recipient);
        const baileys=require("@whiskeysockets/baileys");
        const result=await runAcceptance({baileys,account,recipient,ask,
            report:event=>console.log(JSON.stringify(event)),
            connect:({getMessage})=>connectFresh(baileys,getMessage,{
                signal:abort.signal,showQR:qr=>require("qrcode-terminal").generate(qr,{small:true}),
                report:message=>console.log(message)
            })});
        console.log(JSON.stringify(result));
    }finally{
        console.log("Confira no celular de TESTE os aparelhos conectados e remova o vínculo desta sessão se ainda estiver presente.");
        process.removeListener("SIGINT",stop);
        rl.close();
    }
}
if(require.main===module)main().catch(()=>{console.error("Teste encerrado sem aprovação automática. Confira o estado dos aparelhos conectados; não repita um envio incerto.");process.exitCode=1;});
module.exports={checkInvocation,deadline};
