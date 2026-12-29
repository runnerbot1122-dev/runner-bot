"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPilot}=require("../src/utils/gitplogTablePilot");
function setup(reportDeliveryApproved=()=>false){
 const calls=[];
 const factory=()=>{};
 const socket={async sendRichAIResponse(...args){calls.push(args);}};
 const env={RUNNER_GITPLOG_TABLE_PILOT:"true",RUNNER_GITPLOG_PILOT_SESSION:"candidate"};
 const p=createPilot({verifyFactory:f=>f===factory,reportDeliveryApproved});
 const opts={socket,factory,sessionId:"candidate",managed:null,env};
 const chat="123@s.whatsapp.net";
 const ctx={sock:socket,chat,sender:chat,sessionId:"candidate",isOwner:true,isGroup:false,message:{key:{id:"test",remoteJid:chat,fromMe:false}}};
 return {calls,factory,socket,env,p,opts,ctx};
}
test("pilot stays disabled without exact opt-in, factory, local session and method",()=>{
 const {p,opts}=setup();
 for(const o of [{env:{}},{sessionId:"main"},{managed:{}},{factory:()=>{}},{socket:{}}])assert.equal(p.bind({...opts,...o}),null);
});
test("requires connected exact session, then submits one synthetic native table",async()=>{
 const {p,opts,ctx,calls}=setup();
 const binding=p.bind(opts);
 assert.equal((await p.run(ctx)).code,"pilot_unavailable");
 binding.open();
 assert.equal((await p.run({...ctx,sessionId:"main"})).code,"pilot_unavailable");
 const result=await p.run(ctx);
 assert.equal(result.status,"submitted_unverified");
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],ctx.chat);
 assert.equal(calls[0][1].table.headers.length,2);
 assert.equal((await p.run(ctx)).code,"pilot_used");
});
test("rejects nonowners, internal/AI calls, outgoing commands and cross-chat contexts",async()=>{
 const {p,opts,ctx,calls}=setup();p.bind(opts).open();
 for(const c of [{...ctx,isOwner:false},{...ctx,isInternal:true},{...ctx,aiToolCall:true},{...ctx,message:{key:{...ctx.message.key,fromMe:true}}},{...ctx,chat:"234@s.whatsapp.net"}])assert.equal((await p.run(c)).code,"forbidden");
 assert.equal(calls.length,0);
});
test("group owner uses exact authorized originating group",async()=>{
 const {p,opts,ctx,calls}=setup();p.bind(opts).open();
 const chat="123-456@g.us";
 const result=await p.run({...ctx,chat,isGroup:true,message:{key:{...ctx.message.key,remoteJid:chat,participant:ctx.sender}}});
 assert.equal(result.status,"submitted_unverified");
 assert.equal(calls[0][0],chat);
});
test("failed submission is not retried and closed socket cannot reopen pilot",async()=>{
 const {p,opts,ctx,socket}=setup();let calls=0;
 socket.sendRichAIResponse=async()=>{calls++;throw Error("private error");};
 const binding=p.bind(opts);binding.open();
 assert.deepEqual(await p.run(ctx),{ok:false,code:"submission_uncertain"});
 assert.equal((await p.run(ctx)).code,"pilot_used");
 binding.close();binding.open();
 assert.equal((await p.run(ctx)).code,"pilot_unavailable");
 assert.equal(calls,1);
});

test("structured table route uses native Gitplog public method only after explicit approval",async()=>{
 const {sendTable}=require("../src/utils/aiRichMessages");
 let approved=false;
 const f=setup(()=>approved),replies=[];
 f.ctx.reply=async text=>replies.push(text);
 f.socket.relayMessage=()=>{throw Error("legacy relay forbidden");};
 f.p.bind(f.opts).open();
 const options={enabled:true,env:{RUNNER_SDK:"gitplog"},getPilot:()=>f.p,getRegistry:()=>({has:s=>s===f.socket})};
 const table={title:"Status",headers:["Campo","Valor"],rows:[["Ping","OK"]]};
 assert.equal(await sendTable(f.ctx,table,options),"plain");
 assert.equal(f.calls.length,0);
 approved=true;
 assert.equal(await sendTable(f.ctx,table,options),"native_submitted");
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.calls[0][1].table.rows,table.rows);
 assert.equal(replies.length,1);
 assert.equal(await sendTable(f.ctx,{...table,description:"Keep this text"},options),"plain");
 assert.match(replies[1],/Keep this text/);
 const submit=f.p.prepareReport(f.ctx,table);
 f.ctx.message.key.id="changed";
 await assert.rejects(submit(),/gitplog_table_unavailable/);
 assert.equal(f.calls.length,1);
});
test("unbound candidate cannot reach legacy relay and uncertain submission is never repeated as text",async()=>{
 const {sendTable}=require("../src/utils/aiRichMessages");
 const f=setup(()=>true),replies=[];
 f.ctx.reply=async text=>replies.push(text);
 f.socket.user={id:"999@s.whatsapp.net"};
 f.socket.relayMessage=()=>{throw Error("legacy relay forbidden");};
 f.socket.sendRichAIResponse=async()=>{throw Error("submission uncertain");};
 const opts={enabled:true,env:{RUNNER_SDK:"gitplog"},getPilot:()=>f.p,getRegistry:()=>({has:()=>false})};
 const table={title:"Status",headers:["Campo","Valor"],rows:[["Ping","OK"]]};
 assert.equal(await sendTable(f.ctx,table,opts),"plain");
 assert.equal(replies.length,1);
 f.p.bind(f.opts).open();
 opts.getRegistry=()=>({has:s=>s===f.socket});
 await assert.rejects(sendTable(f.ctx,table,opts),/submission uncertain/);
 assert.equal(replies.length,1);
});

test("candidate rich diagnostic refuses historical codec mode before any legacy function executes",async()=>{
 const vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
 const source=fs.readFileSync(path.join(__dirname,"../src/commands/owner/richteste.js"),"utf8");
 const legacy=()=>{throw Error("legacy codec called");},module={exports:{}},sent=[];
 const ctx={isOwner:true,isGroup:false,sender:"123@s.whatsapp.net",chat:"123@s.whatsapp.net",sessionId:"gitplog-candidate",prefix:"7",message:{key:{id:"fixture",remoteJid:"123@s.whatsapp.net",fromMe:false}},sock:{sendMessage:async(jid,content)=>sent.push(content.text)}};
 const modules={"../../utils/aiRichNativePilot":{runRichPilot:legacy},"../../utils/aiRichEngineV2":{runV2:legacy,runClassic3:legacy,matrix:legacy,fixture:legacy},"../../utils/aiOwnerChatAccess":{allowedOwnerChat:c=>c.isOwner},"../../utils/aiRichShape":{},"../../utils/responseChannelContext":{getChannelContext:()=>null,withChannel:v=>v},"../../utils/gitplogPublicPoll":{registry:{has:s=>s===ctx.sock}},"../../utils/gitplogPollRouting":require("../src/utils/gitplogPollRouting")};
 vm.runInNewContext(source,{module,require(id){if(!Object.hasOwn(modules,id))throw Error("unexpected module "+id);return modules[id];}});
 for(const mode of ["codec","enviar","semcanal","v2codec","v2enviar","v2semcanal","classico3codec","classico3"]){
  const r=await module.exports.execute({...ctx,args:[mode]});assert.equal(r.code,"legacy_sdk_unavailable");
 }
 assert.equal(sent.length,8);
});

test("live Gitplog profile activates native botinfo table in private and group without duplicate submission",async()=>{
 const {liveTableApproved}=require("../src/utils/gitplogTablePilot");
 const {sendRichTable}=require("../src/utils/aiRichTable");
 const sessionId="local-session-nova",env={RUNNER_SDK:"gitplog",RUNNER_GITPLOG_LIVE:"true",RUNNER_HOST:"altare",RUNNER_ALTARE_LIVE:"true",RUNNER_ALTARE_PAIRING:"false",RUNNER_AUTH_STORE:"local",RUNNER_SETTINGS_STORE:"supabase",RUNNER_GITPLOG_LIVE_SESSION:sessionId,RUNNER_VAULT_SESSION_ID:"fixture"};
 const factory=()=>{},native=[],fallback=[];
 const socket={async sendRichAIResponse(...args){native.push(args);},async sendMessage(...args){fallback.push(args);}};
 const pilot=createPilot({verifyFactory:f=>f===factory,liveBindingApproved:liveTableApproved,reportDeliveryApproved:c=>liveTableApproved(c,env)});
 const opts={socket,factory,sessionId,managed:null,env};
 assert.equal(pilot.bind({...opts,env:{...env,RUNNER_GITPLOG_LIVE:"false"}}),null);
 assert.equal(pilot.bind({...opts,sessionId:"other"}),null);
 const binding=pilot.bind(opts);assert.ok(binding);
 const sender="123@s.whatsapp.net",ctx={sessionId,sock:socket,chat:sender,sender,isOwner:true,isGroup:false,message:{key:{id:"one",fromMe:false,remoteJid:sender}}};
 const input={title:"Botinfo",headers:["Campo","Valor"],rows:[["Nome","Fixture"],["Usuários",0]]};
 const o={getPilot:()=>pilot,log(){}};
 assert.equal((await sendRichTable(ctx,input,o)).format,"text");
 binding.open();
 assert.deepEqual(await sendRichTable(ctx,input,o),{format:"native",status:"submitted_unverified"});
 const chat="123-456@g.us",group={...ctx,chat,isGroup:true,message:{key:{id:"two",fromMe:false,remoteJid:chat,participant:sender}}};
 assert.equal((await sendRichTable(group,input,o)).format,"native");
 assert.deepEqual(native.map(x=>x[0]),[sender,chat]);
 assert.deepEqual(native[1][1].table.rows,[["Nome","Fixture"],["Usuários","0"]]);
 assert.equal(pilot.prepareReport({...group,isOwner:false},input),null);
 assert.equal(pilot.prepareReport({...group,aiToolCall:true},input),null);
 socket.sendRichAIResponse=async()=>{throw Error("must not use replacement");};
 await assert.rejects(sendRichTable(group,input,o),/GITPLOG_TRANSPORT_UNAVAILABLE/);
 assert.equal(fallback.length,1);assert.equal(native.length,2);
 binding.close();
 assert.equal(pilot.prepareReport(group,input),null);
});
