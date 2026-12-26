"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createRichContinuity,requestedFormat,TTL}=require("../src/utils/aiRichContinuity");
const {createRichResponse}=require("../src/utils/aiRichResponse");
const option=label=>({label,description:"Descrição",answer:"Explicação de "+label});
const plan={format:"list",text:"Escolha uma opção.",options:["A","B","C"].map(option)};
function ctx(text="Mostre as mesmas opções com botões",chat="123-456@g.us",sender="333@s.whatsapp.net",sessionId="test"){
 const sent=[];
 return {chat,sender,sessionId,isOwner:true,isGroup:true,naturalOwnerVerified:true,text,message:{key:{id:"fixture",fromMe:false,remoteJid:chat,participant:sender},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...args)=>sent.push(args)},sent};
}
function fixture(){let now=1000;const calls=[];const c=createRichContinuity({now:()=>now,getSettings:()=>({mode:"owner"}),deliver:async(_ctx,p)=>{calls.push(p);return true;}});return {c,calls,advance:ms=>now+=ms};}
function save(c,context,p=plan){const token=c.begin(context);assert.ok(token);assert.equal(c.remember(context,p,token),true);c.end(token);}
test("explicit transformation syntax does not route ordinary commands",()=>{
 assert.equal(requestedFormat("Agora mostre as mesmas opções em lista interativa"),"list");
 assert.equal(requestedFormat("Converta as opções em texto"),"text");
 assert.equal(requestedFormat("Mostre as mesmas opções com botões"),"quick");
 for(const x of ["execute opções","mostre opções de programação","faça deploy","continue"])assert.equal(requestedFormat(x),null);
});
test("converts without a provider, preserving all labels and answers",async()=>{
 const {c,calls}=fixture(),x=ctx();save(c,x);
 assert.equal(await c.reformat(x),true);
 assert.deepEqual(calls,[{...plan,format:"quick"}]);
 const t=ctx("Converta as opções em texto");assert.equal(await c.reformat(t),true);assert.match(t.sent[0][1].text,/Explicação de C/);
});
test("prevents cross-sender, cross-chat and cross-session leakage",async()=>{
 const {c,calls}=fixture();save(c,ctx());
 for(const x of [ctx(undefined,"321-456@g.us"),ctx(undefined,undefined,"444@s.whatsapp.net"),ctx(undefined,undefined,undefined,"other")]){
  assert.equal(await c.reformat(x),true);assert.match(x.sent[0][1].text,/Não tenho opções recentes/);
 }
 assert.equal(calls.length,0);
});
test("expiry and clearing invalidate state and in-flight writes",async()=>{
 const {c,calls,advance}=fixture(),x=ctx();save(c,x);advance(TTL);
 await c.reformat(x);assert.equal(calls.length,0);
 save(c,x);const t=c.begin(x);c.clear(x);assert.equal(c.remember(x,plan,t),false);c.end(t);
 await c.reformat(x);assert.equal(calls.length,0);
});
test("more than three choices are never silently truncated",async()=>{
 const {c,calls}=fixture(),x=ctx();save(c,x,{...plan,options:[...plan.options,option("D")]});
 await c.reformat(x);assert.equal(calls.length,0);assert.match(x.sent[0][1].text,/até três opções/);
});
test("rejects forged context, quotes and disabled mode",async()=>{
 const {c,calls}=fixture(),x=ctx();save(c,x);
 for(const bad of [{...x,isOwner:false},{...x,isInternal:true},{...x,isCommand:true},{...x,naturalOwnerVerified:false},{...x,message:{...x.message,message:{extendedTextMessage:{text:x.text,contextInfo:{quotedMessage:{conversation:"old"}}}}}}])assert.equal(await c.reformat(bad),false);
 const off=createRichContinuity({getSettings:()=>({mode:"off"})});assert.equal(await off.reformat(x),false);assert.equal(calls.length,0);
});
test("successful planner response becomes reformattable; failed delivery does not",async()=>{
 const {c,calls}=fixture(),x=ctx("Me dê opções de estudo para aprender JavaScript");
 const run=createRichResponse({continuity:c,ask:async()=>({text:JSON.stringify(plan)}),deliver:async()=>true});
 assert.equal(await run(x),true);await c.reformat(ctx());assert.equal(calls.length,1);
 c.clear(x);const blocked=createRichResponse({continuity:c,ask:async()=>({text:JSON.stringify(plan)}),deliver:async()=>false});
 await blocked(x);assert.match(x.sent[0][1].text,/Explicação de A/);
 await c.reformat(ctx());assert.equal(calls.length,1);
});

test("ordinal references return only the original option, without a model or menu transport",async()=>{
 const {c,calls}=fixture(),x=ctx();save(c,x);
 for(const [text,answer] of [["Me explica a segunda opção","B: Explicação de B"],["Qual era a opção 1?","A: Explicação de A"],["Mostra a última alternativa","C: Explicação de C"]]){
  const q=ctx(text);assert.equal(await c.reformat(q),true);assert.equal(q.sent[0][1].text,answer);
 }
 const invalid=ctx("Explique a quinta opção");await c.reformat(invalid);assert.match(invalid.sent[0][1].text,/não existe/);
 assert.equal(await c.reformat(ctx("execute a segunda opção")),false);
 assert.equal(calls.length,0);
});
test("ordinal queries cannot recover another scope or expired plan",async()=>{
 const {c,advance}=fixture();save(c,ctx());
 const other=ctx("Explique a segunda opção",undefined,"444@s.whatsapp.net");
 await c.reformat(other);assert.match(other.sent[0][1].text,/Não tenho opções recentes/);
 advance(TTL);const stale=ctx("Explique a segunda opção");await c.reformat(stale);assert.match(stale.sent[0][1].text,/Não tenho opções recentes/);
});
