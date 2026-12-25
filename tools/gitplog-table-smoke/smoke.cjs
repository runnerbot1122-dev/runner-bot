"use strict";
// Separate interactive smoke test. Never imports Runner's production config or sessions.
const fs=require("node:fs/promises");
const path=require("node:path");
const readline=require("node:readline/promises");
const {createGitplogTableAdapter}=require("./gitplog-table");
const expected="1.1.1";
const sessionName=".gitplog-smoke-auth";
const fixture=Object.freeze({title:"Runner — teste Gitplog",headers:["Recurso","Resultado"],rows:[["Tabela","Teste de renderização"],["SDK","Gitplog 1.1.1"],["Cliente","A confirmar"]]});
function number(value){if(!/^[1-9]\d{7,14}$/.test(value))throw Error("INVALID_PHONE");return value;}
function account(id){return typeof id==="string"&&/^([1-9]\d{7,14})(?::\d+)?@s\.whatsapp\.net$/.exec(id)?.[1]||null;}
async function checkManifest(root){
 const p=JSON.parse(await fs.readFile(path.join(root,"package-lock.json"),"utf8"));
 const e=p.packages?.["node_modules/gitplog"];
 if(e?.version!==expected||e.integrity!=="sha512-LgJcyWAKMWGxaxGt7D6pouAbawNWp4N9aYuHrgCQ7ys8vPtbjiKz+/F8cb92UjLVu0PToRTJzv+v4SZa6V3W6Q==")throw Error("GITPLOG_LOCK_MISMATCH");
}
async function main(){
 const root=__dirname;
 if(process.cwd()!==root)throw Error("START_FROM_ISOLATED_PACKAGE");
 if(process.env.RUNNER_AUTH_STORE||process.env.SUPABASE_SECRET_KEY||process.env.SESSION_VAULT_KEY)throw Error("PRODUCTION_ENVIRONMENT_REFUSED");
 await checkManifest(root);
 if(process.argv.includes("--offline-check")){
  const sdk=require("gitplog");
  if(typeof (sdk.default||sdk.makeWASocket)!=="function"||typeof sdk.useMultiFileAuthState!=="function")throw Error("SDK_API_MISSING");
  console.log("SMOKE_OFFLINE_CHECK_OK");
  return;
 }
 if(process.argv.length!==3||process.argv[2]!=="--live"||!process.stdin.isTTY||!process.stdout.isTTY)throw Error("EXPLICIT_PRIVATE_TERMINAL_REQUIRED");
 const rl=readline.createInterface({input:process.stdin,output:process.stdout});
 let sock,save=Promise.resolve(),saveFailed=false,timer;
 const auth=path.join(root,sessionName);
 const ask=async prompt=>(await rl.question(prompt)).trim();
 try{
  console.log("Gitplog 1.1.1 — teste isolado. Based on @gitplog/GO by Gitplog.");
  console.log("Não use a conta pessoal do WhatsApp como conta do bot. Não copie sessões antigas.");
  if(await ask("Confirme que parou o Runner antigo e aceita testar uma biblioteca de terceiros. Digite TESTAR: ")!=="TESTAR")return;
  const bot=number(await ask("Número do bot (DDI, DDD e número, sem +): "));
  const recipient=number(await ask("Seu número para receber uma única tabela de teste: "));
  if(bot===recipient)throw Error("SEPARATE_RECIPIENT_REQUIRED");
  await fs.mkdir(auth,{mode:0o700}).catch(e=>{if(e.code!=="EEXIST")throw e;});
  const st=await fs.lstat(auth);
  if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0)throw Error("UNSAFE_AUTH_DIR");
  const sdk=require("gitplog");
  const {state,saveCreds}=await sdk.useMultiFileAuthState(auth);
  if(state.creds.registered&&account(state.creds.me?.id)!==bot)throw Error("WRONG_EXISTING_TEST_ACCOUNT");
  sock=(sdk.default||sdk.makeWASocket)({auth:state,printQRInTerminal:false,markOnlineOnConnect:false,connectTimeoutMs:30000,defaultQueryTimeoutMs:30000});
  sock.ev.on("creds.update",()=>{save=save.then(()=>saveCreds()).catch(()=>{saveFailed=true;});});
  let pairedRequested=false;
  const ready=new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error("CONNECTION_TIMEOUT")),180000);
   sock.ev.on("connection.update",async update=>{
    if(update.connection==="open"){resolve();return;}
    if(update.connection==="close"){reject(Error("CONNECTION_CLOSED_RERUN_IF_PAIRED"));return;}
    if(!state.creds.registered&&!pairedRequested&&update.qr){
     pairedRequested=true;
     try{
      const code=await sock.requestPairingCode(bot);
      console.log("Código de pareamento (somente neste terminal privado): "+code);
     }catch{reject(Error("PAIRING_REQUEST_FAILED"));}
    }
   });
  });
  await ready;clearTimeout(timer);await save;
  if(saveFailed||account(sock.user?.id)!==bot)throw Error("ACCOUNT_OR_AUTH_NOT_VERIFIED");
  const adapter=createGitplogTableAdapter(sock,{enabled:true});
  if(!adapter.capabilities.available)throw Error("PUBLIC_TABLE_API_MISSING");
  if(await ask("Conexão aberta. Enviar UMA tabela ao número informado? Digite ENVIAR: ")!=="ENVIAR")return;
  await adapter.sendTable(recipient+"@s.whatsapp.net",fixture);
  console.log("Solicitação concluída. Confira a renderização no iPhone; entrega ainda não confirmada.");
 }finally{
  clearTimeout(timer);
  if(sock){try{sock.end?.();}catch{}}
  await save;
  rl.close();
 }
}
main().catch(e=>{const msg=typeof e?.message==="string"&&/^[A-Z_]{3,80}$/.test(e.message)?e.message:"SMOKE_FAILED";console.error(msg);process.exitCode=1;});
