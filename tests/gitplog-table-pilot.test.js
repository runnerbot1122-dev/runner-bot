"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPilot}=require("../src/utils/gitplogTablePilot");
function setup(){
 const calls=[];
 const factory=()=>{};
 const socket={async sendRichAIResponse(...args){calls.push(args);}};
 const env={RUNNER_GITPLOG_TABLE_PILOT:"true",RUNNER_GITPLOG_PILOT_SESSION:"candidate"};
 const p=createPilot({verifyFactory:f=>f===factory});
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
