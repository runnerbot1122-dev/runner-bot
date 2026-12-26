import assert from "node:assert/strict";
import {createRequire} from "node:module";
import path from "node:path";
import {pathToFileURL} from "node:url";
const require=createRequire(import.meta.url);
const official=await import("@whiskeysockets/baileys");
const candidate=await import("@cielstave/baileys");
const builder=await import(pathToFileURL(path.resolve("node_modules/@cielstave/baileys/lib/Extensions/rich-response.js")));
assert.equal(typeof builder.buildAIRichResponse,"function");
assert.equal(typeof candidate.getRichResponse,"function");
for(const lib of [official,candidate]){
 const codec=lib.proto?.Message;
 for(const f of ["fromObject","encode","decode"])assert.equal(typeof codec?.[f],"function");
}
const fixtures=[
 [{type:"text",text:"Comparativo de estudo"},{type:"table",rows:[{cells:["Linguagem","Finalidade"],heading:true},{cells:["JavaScript","Web"],heading:false},{cells:["Python","Automação"],heading:false}]},{type:"text",text:"Dados fictícios."}],
 [{type:"text",text:"Relatório sintético"},{type:"table",rows:[{cells:["Área","Estado","Valor","Unidade","Nota"],heading:true},{cells:["Teste A","OK","12","MiB","válido"],heading:false},{cells:["Teste B","Pendente","0","ms","não medido"],heading:false}]}]
];
const normalize=blocks=>blocks.map(b=>b.type==="table"?{type:b.type,rows:b.rows.map(r=>({cells:[...r.cells],heading:Boolean(r.heading)}))}:{type:b.type,text:b.text});
async function read(value){
 const parsed=await candidate.getRichResponse(value);
 assert.ok(Array.isArray(parsed?.blocks),"parser did not return blocks");
 return normalize(parsed.blocks);
}
let failures=0;
for(const [index,blocks] of fixtures.entries()){
 const label="fixture_"+(index+1);
 const output=await builder.buildAIRichResponse({blocks:structuredClone(blocks)});
 assert.ok(output?.richResponseMessage);
 const want=normalize(blocks);
 assert.deepEqual(await read(output),want);
 const cc=candidate.proto.Message,oc=official.proto.Message;
 const originalBytes=cc.encode(cc.fromObject(output)).finish();
 assert.ok(originalBytes.length>0&&originalBytes.length<65536);
 assert.deepEqual(await read(cc.decode(originalBytes)),want,"candidate codec lost content");
 console.log("RICH_CANDIDATE_CODEC_OK",JSON.stringify({label,bytes:originalBytes.length}));
 for(const direction of ["candidate_bytes_to_official","candidate_object_to_official"]){
  try{
   const intermediate=direction==="candidate_bytes_to_official"?oc.decode(originalBytes):oc.fromObject(output);
   assert.ok(intermediate.richResponseMessage,"official codec lost rich response");
   const bytes=oc.encode(intermediate).finish();
   const recovered=cc.decode(bytes);
   assert.deepEqual(await read(recovered),want);
   console.log("RICH_CROSS_CODEC_OK",JSON.stringify({label,direction,bytes:bytes.length,blocks:want.length}));
  }catch(e){
   failures++;
   console.log("RICH_CROSS_CODEC_FAILED",JSON.stringify({label,direction,error:e?.name||"Error",message:String(e?.message||"").slice(0,250)}));
  }
 }
}
console.log("RICH_CROSS_CODEC_SUMMARY",JSON.stringify({fixtures:fixtures.length,failures,clientRendering:"unverified",network:false}));
assert.equal(failures,0,"cross-codec compatibility failed");
