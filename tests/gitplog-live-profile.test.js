"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),vm=require("node:vm");
const {assertLiveSdkMode}=require("../src/utils/gitplogBootMode");
const {runtimeProfile}=require("../src/utils/gitplogRuntime");
const {createSdkLoader}=require("../src/utils/gitplogSdkProfile");
const {assertRegisteredAuth}=require("../src/utils/gitplogLocalAuth");
const live={RUNNER_SDK:"gitplog",RUNNER_HOST:"altare",RUNNER_ALTARE_LIVE:"true",RUNNER_ALTARE_PAIRING:"false",RUNNER_GITPLOG_LIVE:"true",RUNNER_GITPLOG_LIVE_SESSION:"local-session-nova",RUNNER_AUTH_STORE:"local",RUNNER_SETTINGS_STORE:"supabase",RUNNER_VAULT_SESSION_ID:"settings-fixture"};
test("live mode requires exact Altare single-session profile before SDK import",()=>{
 assert.equal(assertLiveSdkMode(live),"gitplog");
 assert.deepEqual(runtimeProfile({sessionId:"local-session-nova",env:live}),{provider:"gitplog",authPath:"src/sessions/local-session-nova",offlineOnly:false});
 for(const key of Object.keys(live)){
  const env={...live};delete env[key];
  assert.throws(()=>assertLiveSdkMode(env),/GITPLOG_(LIVE_PROFILE_INVALID|OFFLINE_MIGRATION_ONLY)/);
 }
 for(const env of [{...live,RUNNER_ALTARE_PAIRING:"true"},{...live,BOT_DEV_POLL_ACCEPTANCE:"true"},{...live,BOT_DEV_POLL_NATIVE_BASELINE:"true"},{...live,RUNNER_AUTH_STORE:"supabase"}])assert.throws(()=>assertLiveSdkMode(env),/GITPLOG_LIVE_PROFILE_INVALID/);
 let imports=0;const factory=()=>{},sdk={default:factory,useMultiFileAuthState(){},fetchLatestWaWebVersion(){},downloadMediaMessage(){},normalizeMessageContent(){},DisconnectReason:{loggedOut:401}};
 const loader=createSdkLoader({candidate:()=>{imports++;return sdk;},verify:f=>f===factory});
 assert.throws(()=>loader.load({sessionId:"wrong",env:live}),/SESSION_MISMATCH/);
 assert.throws(()=>loader.load({sessionId:"local-session-nova",env:live,purpose:"offline"}),/OFFLINE_PROFILE_REQUIRED/);
 assert.equal(imports,0);
 assert.equal(loader.load({sessionId:"local-session-nova",env:live}).sdk,sdk);assert.equal(imports,1);
});
test("registered local auth check is read-only and rejects missing or linked credentials",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"gitplog-live-fixture-"));
 try{
  const rel="src/sessions/local-session-nova",dir=path.join(root,rel),file=path.join(dir,"creds.json");fs.mkdirSync(dir,{recursive:true});
  assert.throws(()=>assertRegisteredAuth(rel,{root}));
  const valid=JSON.stringify({registered:true,me:{id:"fixture"},noiseKey:{},signedIdentityKey:{},signedPreKey:{}});
  fs.writeFileSync(file,valid);assert.equal(assertRegisteredAuth(rel,{root}),true);assert.equal(fs.readFileSync(file,"utf8"),valid);
  fs.writeFileSync(file,'{"registered":false}');assert.throws(()=>assertRegisteredAuth(rel,{root}),/LOCAL_AUTH_INVALID/);
  fs.unlinkSync(file);fs.writeFileSync(path.join(root,"fixture.json"),valid);fs.symlinkSync(path.join(root,"fixture.json"),file);assert.throws(()=>assertRegisteredAuth(rel,{root}));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("public pairing remains blocked even with valid live profile",()=>{
 const source=fs.readFileSync(path.join(__dirname,"../pairing-server.js"),"utf8"),calls=[];
 assert.throws(()=>vm.runInNewContext(source,{require(id){calls.push(id);if(id==="dotenv")return {config(){}};if(id==="./src/utils/gitplogBootMode")return {assertLiveSdkMode:()=>assertLiveSdkMode(live)};throw Error("UNEXPECTED_SERVICE");}}),/GITPLOG_PUBLIC_PAIRING_DISABLED/);
 assert.deepEqual(calls,["dotenv","./src/utils/gitplogBootMode"]);
});
