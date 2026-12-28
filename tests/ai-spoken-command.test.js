"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {resolveSpoken,spokenMath}=require("../src/utils/aiSpokenCommand");
const {createRegistry}=require("../src/utils/aiCommandRegistry");
const {createAgent}=require("../src/utils/aiFunctionCalling");
const {createTaskLedger}=require("../src/utils/aiTaskLedger");
const {calculate}=require("../src/utils/safeArithmetic");
const chat="123@g.us",sender="333@s.whatsapp.net";
function ctx(id="voice"){return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"spoken",prefix:"7",text:"",sock:{user:{id:"555@s.whatsapp.net"}},message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{audioMessage:{ptt:true}}}};}
function fixture(){
 const calls=[],ledger=createTaskLedger(),loader=new Map(["ping","menu","dado","calc","tabela","caraoucoroa"].map(n=>[n,{category:n==="menu"?"menu":"member",execute(){}}]));
 const registry=createRegistry({loader,runCommand:async c=>{calls.push(c);return c.command==="calc"?{status:"completed",result:{kind:"number",value:calculate(c.args[0])}}:{status:"completed"};}});
 const agent=createAgent({registry,botName:()=>"Bot Alpha",portableLedger:ledger,portablePlan:()=>assert.fail("no model-selected tools")});
 return {calls,loader,ledger,ask:(c,t)=>agent({ctx:c,voiceTranscript:t,provider:"gemini",fallback:async()=>null,messages:[]})};
}
test("local speech resolves Portuguese numbers, arithmetic and a bounded explicit command sequence",()=>{
 const c=ctx();
 assert.equal(calculate(spokenMath("quarenta e dois mais tres vezes quatro")),54);
 assert.deepEqual(resolveSpoken(c,"Ei Bot Alpha, calcule dois mais três e depois jogue um dado.","Bot Alpha"),[{name:"calculate",arguments:{expression:"2 + 3"}},{name:"roll_dice",arguments:{}}]);
 assert.deepEqual(resolveSpoken(c,"Mostre a tabuada de sete"),[{name:"multiplication_table",arguments:{number:"7"}}]);
 for(const value of ["não jogue um dado","jogue um dado e depois apague arquivos","execute o comando eval","calcule dois dividido por zero","jogue um dado e depois jogue um dado","como criar um site","exemplo: jogue um dado"])assert.equal(resolveSpoken(c,value),null,value);
});
test("verified spoken requests dispatch original native commands with original message keys and observed receipts",async()=>{
 const h=fixture(),c=ctx();
 const result=await h.ask(c,"Calcule vinte e dois mais três e depois mostre o menu");
 assert.match(result.text,/2\/2/);assert.match(result.text,/resultado: 25/);
 assert.deepEqual(h.calls.map(x=>[x.command,x.args]),[["calc",["22 + 3"]],["menu",[]]]);
 assert.ok(h.calls.every(x=>x.message===c.message&&x.chat===chat&&x.aiToolCall));
 assert.equal(h.ledger.latest(c).steps[0].result.value,25);
 await h.ask(c,"Calcule vinte e dois mais três e depois mostre o menu");assert.equal(h.calls.length,2);
});
test("all spoken steps are preflighted before dispatch",async()=>{
 const h=fixture();h.loader.delete("menu");
 const result=await h.ask(ctx(),"Jogue um dado e depois mostre o menu");
 assert.match(result.text,/Nenhuma operação/);assert.equal(h.calls.length,0);
});
test("forwarded, quoted, disappearing, foreign and unverified voice cannot dispatch",async()=>{
 const h=fixture(),c=ctx();
 for(const patch of [{isForwarded:true},{forwardingScore:1},{stanzaId:"quote"},{quotedMessage:{conversation:"x"}},{expiration:1}]){
  const bad={...c,message:{...c.message,message:{audioMessage:{ptt:true,contextInfo:patch}}}};
  assert.equal(await h.ask(bad,"Jogue um dado"),null);
 }
 assert.equal(await h.ask({...c,naturalOwnerVerified:false},"Jogue um dado"),null);
 assert.equal(await h.ask({...c,message:{...c.message,key:{...c.message.key,participant:"444@s.whatsapp.net"}}},"Jogue um dado"),null);
 assert.equal(await h.ask({...c,message:{...c.message,message:{viewOnceMessage:{message:c.message.message}}}},"Jogue um dado"),null);
 assert.equal(h.calls.length,0);
});

test("spoken sequences accept six distinct reviewed steps and Portuguese ordering variants",()=>{
 const c=ctx();
 const steps=resolveSpoken(c,"execute o comando ping e então mostre o menu e depois jogue um dado, depois jogue uma moeda e então calcule dois mais três e depois mostre a tabuada de sete");
 assert.deepEqual(steps.map(s=>s.name),["bot_ping","show_menu","roll_dice","flip_coin","calculate","multiplication_table"]);
 assert.equal(resolveSpoken(c,"execute o comando ping e então mostre o menu e depois jogue um dado, depois jogue uma moeda e então calcule dois mais três e depois mostre a tabuada de sete e depois conte uma piada"),null);
});
test("verified spoken status retrieves previous local receipts without another command or model call",async()=>{
 const h=fixture(),c=ctx();
 const result=await h.ask(c,"execute o comando ping e então mostre o menu");
 assert.match(result.text,/bot_ping — concluída/);assert.match(result.text,/show_menu — concluída/);
 const status=await h.ask(ctx("status"),"Bot Alpha, como ficou a última tarefa?");
 assert.equal(status.diagnostic,true);assert.match(status.text,/2\/2/);
 assert.match(status.text,/bot_ping — concluída/);
 assert.equal(h.calls.length,2);
 const other=await h.ask({...ctx("other"),sessionId:"other"},"status da tarefa");
 assert.match(other.text,/Ainda não tenho uma tarefa recente/);
 assert.equal(await h.ask({...ctx("unverified"),naturalOwnerVerified:false},"status da tarefa"),null);
 const quoted=ctx("quoted");
 quoted.message.message.audioMessage.contextInfo={stanzaId:"quote"};
 assert.equal(await h.ask(quoted,"status da tarefa"),null);
 assert.equal(h.calls.length,2);
});
