"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const command=require("../src/commands/admin/addmeta");
const chat="123-456@g.us",jid="867051314767696@bot";
function fixture({result=[{jid,status:"200"}],present=false,throws=false,override={}}={}){
 const calls=[],replies=[];
 const ctx={chat,isGroup:true,isAdmin:true,args:[],prefix:"7",message:{key:{remoteJid:chat,fromMe:false}},reply:async s=>replies.push(s),sock:{groupMetadata:async()=>({participants:present?[{id:jid}]:[]}),groupParticipantsUpdate:async(...args)=>{calls.push(args);if(throws)throw Error("fixture");return result;}},...override};
 return {ctx,calls,replies};
}
test("addmeta and bilingual aliases add only the fixed bot JID in the originating group",async()=>{
 assert.deepEqual(command.name,["addmeta","addai","addmetaai","adicionarmeta"]);
 const f=fixture();assert.deepEqual(await command.execute(f.ctx),{ok:true,status:"added"});
 assert.deepEqual(f.calls,[[chat,[jid],"add"]]);assert.match(f.replies[0],/sucesso/);
});
test("existing participant is not added again",async()=>{
 const f=fixture({present:true});assert.equal((await command.execute(f.ctx)).status,"already_present");assert.equal(f.calls.length,0);
});
test("private, member, internal, mismatched chat and arbitrary targets are rejected",async()=>{
 for(const override of [{isGroup:false},{isAdmin:false},{isInternal:true},{aiToolCall:true},{args:["123@bot"]},{message:{key:{remoteJid:"999@g.us",fromMe:false}}}]){
  const f=fixture({override});assert.equal((await command.execute(f.ctx)).ok,false);assert.equal(f.calls.length,0);
 }
});
test("403, 409, invitation-only and mismatched successful results never claim success",async()=>{
 for(const result of [[{jid,status:"403"}],[{jid,status:"409"}],[{jid,status:"408"}],[{jid:"123@bot",status:"200"}],[],undefined]){
  const f=fixture({result:result??null});assert.equal((await command.execute(f.ctx)).ok,false);assert.doesNotMatch(f.replies[0],/com sucesso/);
 }
 const f=fixture({throws:true});assert.equal((await command.execute(f.ctx)).ok,false);assert.equal(f.calls.length,1);
});
test("a real membership confirmation can establish success when response lacks the JID",async()=>{
 const f=fixture({result:[{status:"200"}]});let reads=0;
 f.ctx.sock.groupMetadata=async()=>({participants:++reads===1?[]:[{id:jid}]});
 assert.equal((await command.execute(f.ctx)).status,"added");assert.equal(f.calls.length,1);
});
test("actual loader maps each alias to the same admin command",()=>{
 const loader=require("../src/core/loader"),c=loader.get("addmeta");assert.ok(c);assert.equal(c.category,"admin");
 for(const alias of command.name)assert.equal(loader.get(alias),c);
});
