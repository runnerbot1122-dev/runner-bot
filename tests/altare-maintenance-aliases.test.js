"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const paths={atualizar:["atualizar","update","upgrade"],versao:["versao","version"],diagnostico:["diagnostico","diagnostics","healthcheck"],rollback:["rollback","restoreversion"],logs:["logs","updatelogs"],reiniciar:["reiniciar","restart","reboot","r"]};
test("maintenance names preserve Portuguese and English aliases on the same command object",()=>{
 const aliases=new Set();
 for(const [name,expected] of Object.entries(paths)){
  const command=require("../src/commands/owner/"+name);
  assert.ok(Array.isArray(command.name),name);
  for(const alias of expected){assert.ok(command.name.includes(alias),alias);assert.ok(!aliases.has(alias),alias);aliases.add(alias);}
  assert.equal(typeof command.execute,"function");
 }
});
test("actual command loader resolves English aliases to the existing owner command",()=>{
 const loader=require("../src/core/loader");
 for(const [name,expected] of Object.entries(paths)){
  const original=loader.get(name);
  assert.ok(original,name);
  assert.equal(original.category,"owner");
  for(const alias of expected)assert.equal(loader.get(alias),original,"Alias conflict: "+alias);
 }
});
test("maintenance aliases do not grant access to nonowners or group updates",async()=>{
 const loader=require("../src/core/loader");
 for(const alias of ["update","upgrade","restoreversion","updatelogs","version","diagnostics","healthcheck"]){
  let replied=false;
  const ctx={chat:"123@s.whatsapp.net",isOwner:false,isGroup:false,args:[],message:{key:{remoteJid:"123@s.whatsapp.net",fromMe:false}},reply:async()=>{replied=true;}};
  assert.equal((await loader.get(alias).execute(ctx)).ok,false,alias);
  assert.equal(replied,true,alias);
 }
});
