"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {intent,requestFor,answerArtifact,deliverArtifact}=require("../src/utils/aiTextArtifact");
const {createMultimodalContext,serializeReferencedHistory,answerFollowup}=require("../src/utils/aiMultimodalContext");
const {outputSettings,completeText}=require("../src/utils/aiProviders");
const {answerLocalVoice}=require("../src/utils/aiLocalVoiceReply");
const chat="123@g.us",sender="333@s.whatsapp.net",key={id:"doc1",fromMe:true,remoteJid:chat};
function ctx(text,id="one"){const sent=[];return {chat,sender,isGroup:true,isOwner:true,naturalOwnerVerified:true,sessionId:"artifact",text,message:{key:{id,remoteJid:chat,participant:sender,fromMe:false},message:{conversation:text}},sock:{user:{id:"555@s.whatsapp.net"},sendMessage:async(...a)=>{sent.push(a);return {key};}},sent};}
test("explicit text artifact generation and export recognize both formats",()=>{
 assert.deepEqual(intent("Crie um resumo em um arquivo TXT"),{mode:"generate",format:"txt"});
 assert.deepEqual(intent("Gere um documento Markdown sobre Node.js"),{mode:"generate",format:"md"});
 assert.deepEqual(intent("Transforme essa resposta em arquivo Markdown"),{mode:"export",format:"md"});
 for(const s of ["O que é TXT?","o que é um arquivo PDF?","crie um comando em arquivo TXT","não crie um arquivo TXT","gere um arquivo TXT e um arquivo Markdown"])assert.equal(intent(s),null);
 assert.equal(requestFor({...ctx("gere um arquivo TXT"),naturalOwnerVerified:false},"gere um arquivo TXT"),null);
});
test("document profile rejects truncated output and sends complete UTF-8 bytes with fixed filename",async()=>{
 const c=ctx("Crie um guia em arquivo Markdown"),text="# Guia\n"+"á".repeat(7000);
 assert.deepEqual(outputSettings({profile:"document"}),{tokens:4096,chars:12000});
 assert.throws(()=>completeText(text,"gemini","MAX_TOKENS",{profile:"document"}),{code:"incomplete_response"});
 const result=await answerArtifact(c,c.text,null,"gemini",{ask:async(p,m,f,o)=>{assert.deepEqual(o,{profile:"document"});assert.equal(JSON.parse(m[1].content).formato,"md");return {text};}});
 assert.equal(result.kind,"artifact");
 await deliverArtifact(c,{...result,filename:"ignored.exe"},{channel:()=>null});
 assert.equal(c.sent.length,1);assert.equal(c.sent[0][1].document.toString("utf8"),text);assert.equal(c.sent[0][1].fileName,"documento.md");assert.equal(c.sent[0][1].mimetype,"text/plain");
 await assert.rejects(deliverArtifact(c,{...result,format:"exe"}),{code:"artifact_invalid"});
});
test("export uses confirmed exact content without calling any model and rejects stale scope",async()=>{
 const store=createMultimodalContext(),c=ctx("gere um código"),text="x".repeat(8500)+" FINAL";
 store.complete(store.begin(c),"code",c.text,text,{key});
 const q=ctx("Transforme essa resposta em arquivo TXT","two");
 q.message.message={extendedTextMessage:{text:q.text,contextInfo:{stanzaId:"doc1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{conversation:"wrong"}}}};
 const options={ask:()=>assert.fail("export is local")};
 assert.deepEqual(await answerArtifact(q,q.text,store.begin(q),"gemini",options),{kind:"artifact",format:"txt",text});
 const other={...q,sessionId:"other"};
 assert.equal((await answerArtifact(other,q.text,store.begin(other),"gemini",options)).kind,"text");
 const unquoted=ctx("Envie o código anterior em arquivo TXT","three");
 assert.equal((await answerArtifact(unquoted,unquoted.text,store.begin(unquoted),"gemini",options)).text,text);
});
test("document reference retains all content for exact review and local voice export",async()=>{
 const store=createMultimodalContext(),c=ctx("gere um documento"),text="x".repeat(9000)+" FINAL";
 store.complete(store.begin(c),"artifact",c.text,text,{key});
 const q=ctx("","two");
 q.message.message={audioMessage:{ptt:true,contextInfo:{stanzaId:"doc1",participant:"555@s.whatsapp.net",remoteJid:chat,quotedMessage:{documentMessage:{fileName:"documento.txt"}}}}};
 const task=store.begin(q);
 assert.equal(JSON.parse(serializeReferencedHistory(task)).resposta,text);
 const result=await answerLocalVoice(q,"Transforme esse documento em arquivo Markdown",task,"gemini",{ask:()=>assert.fail("export is local")});
 assert.deepEqual(result,{kind:"artifact",format:"md",text});
 await answerFollowup(task,"explique o final",{ask:async messages=>{assert.match(messages[1].content,/ FINAL/);return {text:"ok"};}});
});
test("uncertain document submission never retries",async()=>{
 const c=ctx("gere um arquivo TXT");let calls=0;
 c.sock.sendMessage=async()=>{calls++;throw Error("unknown");};
 await assert.rejects(deliverArtifact(c,{kind:"artifact",format:"txt",text:"conteúdo"},{channel:()=>null}),{code:"ai_reply_submission_uncertain"});assert.equal(calls,1);
});

test("PDF creation and revision select the requested format",()=>{
 assert.deepEqual(intent("Crie um relatório em PDF"),{mode:"generate",format:"pdf"});
 assert.deepEqual(intent("Melhore esse documento em PDF"),{mode:"revise",format:"pdf"});
 assert.deepEqual(intent("Transforme essa resposta em PDF"),{mode:"export",format:"pdf"});
});
test("local PDF writer creates valid page objects, byte offsets and selectable escaped Latin text",()=>{
 const {renderPdf}=require("../src/utils/aiTextPdf");
 const text="Relatório: ação, coração (teste) \\\\ — €\n"+Array.from({length:80},(_,i)=>"Linha "+i).join("\n");
 const bytes=renderPdf(text),s=bytes.toString("latin1");
 assert.ok(s.startsWith("%PDF-1.4\n"));assert.match(s,/\/Count 2\b/);assert.match(s,/\/WinAnsiEncoding/);
 const xref=Number(/startxref\n(\d+)/.exec(s)[1]);assert.equal(s.slice(xref,xref+4),"xref");
 const rows=s.slice(xref).split("\n");const count=Number(rows[1].split(" ")[1]);
 for(let i=1;i<count;i++){const offset=Number(rows[i+2].slice(0,10));assert.ok(s.slice(offset).startsWith(i+" 0 obj\n"));}
 assert.match(s,/E7E36F/);assert.doesNotMatch(s,/\/JavaScript|\/OpenAction|\/Launch/);
 assert.throws(()=>renderPdf("Texto com emoji 😀"),{code:"pdf_unsupported_character"});
});
test("PDF export uses exact scoped content without a provider and sends PDF bytes",async()=>{
 const c=ctx("Crie um relatório"),store=createMultimodalContext(),text="Relatório\nConclusão.";
 store.complete(store.begin(c),"artifact",c.text,text,{key});
 const q=ctx("Transforme esse documento em PDF","two");
 const result=await answerArtifact(q,q.text,store.begin(q),"gemini",{ask:()=>assert.fail("local export")});
 assert.equal(result.format,"pdf");assert.equal(result.text,text);
 await deliverArtifact(q,result,{channel:()=>null});
 assert.equal(q.sent.length,1);assert.equal(q.sent[0][1].fileName,"documento.pdf");assert.equal(q.sent[0][1].mimetype,"application/pdf");
 assert.ok(q.sent[0][1].document.subarray(0,8).equals(Buffer.from("%PDF-1.4")));
});
test("unsupported characters produce a complete explicitly identified TXT fallback",async()=>{
 const c=ctx("Crie um PDF"),text="Texto 😀 integral";
 await deliverArtifact(c,{kind:"artifact",format:"pdf",text},{channel:()=>null});
 assert.equal(c.sent.length,1);assert.equal(c.sent[0][1].fileName,"documento.txt");assert.equal(c.sent[0][1].document.toString("utf8"),text);assert.match(c.sent[0][1].caption,/integral em TXT/);
});
test("explicit revision uses the full previous source, not a model reconstruction",async()=>{
 const c=ctx("Crie um documento"),store=createMultimodalContext(),text="x".repeat(9000)+" FINAL";
 store.complete(store.begin(c),"artifact",c.text,text,{key});
 const q=ctx("Melhore esse documento em PDF","two");
 const result=await answerArtifact(q,q.text,store.begin(q),"openrouter",{ask:async(p,m,f,o)=>{
  assert.equal(p,"openrouter");assert.equal(JSON.parse(m[1].content).referencia,text);assert.equal(o.profile,"document");return {text:"Documento revisado."};
 }});
 assert.deepEqual(result,{kind:"artifact",format:"pdf",text:"Documento revisado."});
 const other={...q,sessionId:"other"};
 assert.equal((await answerArtifact(other,q.text,store.begin(other),"gemini",{ask:()=>assert.fail("no stale reference")})).kind,"text");
});

test("structured table requests recognize CSV and JSON without changing ordinary document intents",()=>{
 assert.deepEqual(intent("Crie uma planilha CSV de estudos"),{mode:"generate",format:"csv"});
 assert.deepEqual(intent("Gere uma tabela em JSON"),{mode:"generate",format:"json"});
 assert.deepEqual(intent("Transforme essa resposta em CSV"),{mode:"export",format:"csv"});
 assert.deepEqual(intent("Revise essa tabela em JSON"),{mode:"revise",format:"json"});
 assert.equal(intent("gere um arquivo CSV e um arquivo JSON"),null);
});
test("table schema validates all cells, rejects ragged or oversized rows and neutralizes spreadsheet formulas",()=>{
 const {parseTable,serializeTable}=require("../src/utils/aiTableArtifact");
 const data=parseTable(JSON.stringify({columns:["Nome","Valor"],rows:[["Item, \"A\"",12],[" =1+2",-3],["@SUM(1)",null],["linha\nnova",false]]}));
 const csv=serializeTable(data,"csv");
 assert.equal(csv,'"Nome","Valor"\r\n"Item, ""A""","12"\r\n"\' =1+2","-3"\r\n"\'@SUM(1)",""\r\n"linha\nnova","false"\r\n');
 assert.deepEqual(JSON.parse(serializeTable(data,"json")),data);
 for(const value of [{columns:["A","a"],rows:[]},{columns:["A"],rows:[[1,2]]},{columns:["A"],rows:[[{}]]},{columns:["A"],rows:Array.from({length:101},()=>[1])},{columns:["A"],rows:[],extra:1}])assert.throws(()=>parseTable(JSON.stringify(value)),{code:"artifact_table_invalid"});
});
test("CSV generation repairs invalid data before delivery, writes real UTF-8 CSV and rejects changed payload",async()=>{
 const c=ctx("Crie uma tabela em CSV");let calls=0;
 const result=await answerArtifact(c,c.text,null,"gemini",{ask:async(p,m,f,o)=>{
  calls++;assert.equal(o.profile,"document");
  if(calls===1)return {text:'{"columns":["A"],"rows":[[1,2]]}'};
  assert.match(m[0].content,/não passou na validação/);return {text:'{"columns":["A"],"rows":[[1]]}'};
 }});
 assert.equal(calls,2);assert.equal(result.format,"csv");await deliverArtifact(c,result,{channel:()=>null});
 assert.equal(c.sent.length,1);assert.equal(c.sent[0][1].fileName,"tabela.csv");assert.equal(c.sent[0][1].mimetype,"text/csv");
 assert.equal(c.sent[0][1].document.toString("utf8"),"\ufeff"+result.text);
 await assert.rejects(deliverArtifact(c,{...result,text:"changed"},{channel:()=>null}),{code:"artifact_invalid"});assert.equal(c.sent.length,1);
});
test("structured conversion requires exact recent source and validates model-produced table",async()=>{
 const c=ctx("gere uma lista"),store=createMultimodalContext(),text="A: 12\nB: 8";
 store.complete(store.begin(c),"text",c.text,text,{key});
 const q=ctx("Transforme essa resposta em JSON","two");
 const result=await answerArtifact(q,q.text,store.begin(q),"openrouter",{ask:async(p,m)=>{
  assert.equal(JSON.parse(m[1].content).referencia,text);assert.equal(JSON.parse(m[1].content).modo,"export");return {text:'{"columns":["Nome","Valor"],"rows":[["A",12],["B",8]]}'};
 }});
 await deliverArtifact(q,result,{channel:()=>null});assert.equal(q.sent[0][1].fileName,"tabela.json");assert.deepEqual(JSON.parse(q.sent[0][1].document.toString("utf8")).rows,[["A",12],["B",8]]);
 const other={...q,sessionId:"other"};
 assert.equal((await answerArtifact(other,q.text,store.begin(other),"gemini",{ask:()=>assert.fail("missing source")})).kind,"text");
});
test("structured documents can also be generated from local voice without exposing raw audio",async()=>{
 const c=ctx("");c.message.message={audioMessage:{ptt:true}};
 const result=await answerLocalVoice(c,"Gere uma tabela em JSON",null,"gemini",{ask:async()=>({text:'{"columns":["Etapa"],"rows":[["Estudar"]]}'})});
 assert.equal(result.kind,"artifact");assert.equal(result.format,"json");assert.equal(result.table.rows[0][0],"Estudar");
});

test("confirmed CSV converts locally to JSON and back preserving scalar types and original strings",async()=>{
 const store=createMultimodalContext(),c=ctx("Crie uma tabela em CSV");
 const {serializeTable}=require("../src/utils/aiTableArtifact");
 const data={columns:["Nome","Valor"],rows:[["=1+2",null],["001",12],["",false],["linha\nnova",-3]]};
 const csv={kind:"artifact",format:"csv",text:serializeTable(data,"csv"),table:data};
 const delivery=await deliverArtifact(c,csv,{channel:()=>null});
 assert.equal(store.complete(store.begin(c),"artifact",c.text,csv.text,delivery,csv),true);
 const q=ctx("Transforme essa tabela em JSON","two");
 const json=await answerArtifact(q,q.text,store.begin(q),"gemini",{ask:()=>assert.fail("local conversion")});
 assert.deepEqual(JSON.parse(json.text),data);
 const second={key:{...key,id:"doc2"}};
 store.complete(store.begin(q),"artifact",q.text,json.text,second,json);
 const r=ctx("Transforme essa tabela em CSV","three");
 const roundtrip=await answerArtifact(r,r.text,store.begin(r),"openrouter",{ask:()=>assert.fail("local conversion")});
 assert.equal(roundtrip.text,csv.text);assert.deepEqual(roundtrip.table,data);
});
test("table metadata binds only confirmed canonical bytes and is isolated across scope and expiry",async()=>{
 let now=0;const store=createMultimodalContext({now:()=>now}),c=ctx("Crie uma tabela em JSON");
 const {serializeTable}=require("../src/utils/aiTableArtifact"),data={columns:["A"],rows:[[1]]};
 const json={kind:"artifact",format:"json",text:serializeTable(data,"json"),table:data};
 assert.equal(store.complete(store.begin(c),"artifact",c.text,json.text,key,json),true);
 assert.equal(store.begin(c).history[0].tableSource,undefined);
 assert.equal(store.complete(store.begin(c),"artifact",c.text,"wrong",{key},json),false);
 assert.equal(store.complete(store.begin(c),"artifact",c.text,json.text,{key},json),true);
 data.rows[0][0]=99;
 const q=ctx("Transforme essa tabela em CSV","two");
 const result=await answerArtifact(q,q.text,store.begin(q),"gemini",{ask:()=>assert.fail("local")});
 assert.deepEqual(result.table.rows,[[1]]);
 const other={...q,sessionId:"other"};
 assert.equal((await answerArtifact(other,q.text,store.begin(other),"gemini",{ask:()=>assert.fail("isolation")})).kind,"text");
 now=10*60*1000+1;assert.equal((await answerArtifact(q,q.text,store.begin(q),"gemini",{ask:()=>assert.fail("expired")})).kind,"text");
});
test("structured revision receives typed original values rather than spreadsheet-escaped CSV",async()=>{
 const store=createMultimodalContext(),c=ctx("Crie tabela em CSV");
 const {serializeTable}=require("../src/utils/aiTableArtifact"),data={columns:["A"],rows:[["=literal"],[false],[null]]};
 const csv={kind:"artifact",format:"csv",text:serializeTable(data,"csv"),table:data};
 store.complete(store.begin(c),"artifact",c.text,csv.text,{key},csv);
 const q=ctx("Revise essa tabela em JSON","two");
 await answerArtifact(q,q.text,store.begin(q),"gemini",{ask:async(p,m)=>{
  assert.deepEqual(JSON.parse(JSON.parse(m[1].content).referencia),data);
  return {text:JSON.stringify(data)};
 }});
});
