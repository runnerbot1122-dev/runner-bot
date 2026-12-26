import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";

const root=path.resolve("node_modules/@cielstave/baileys");
const manifest=JSON.parse(fs.readFileSync(path.join(root,"package.json"),"utf8"));
assert.equal(manifest.name,"@cielstave/baileys");
assert.equal(manifest.version,"1.0.0");
const filename=path.join(root,"lib/Extensions/rich-response.js");
assert.ok(fs.statSync(filename).isFile());
const mod=await import(pathToFileURL(filename));
assert.equal(typeof mod.buildAIRichResponse,"function");
assert.equal(typeof mod.getRichResponse,"function");
console.log("RICH_HELPERS_IMPORTED");
const blocks=[
 {type:"text",text:"Comparativo de estudo"},
 {type:"table",rows:[{cells:["Linguagem","Finalidade"],heading:true},{cells:["JavaScript","Web"],heading:false},{cells:["Python","Automação"],heading:false}]},
 {type:"text",text:"Dados fictícios para teste."}
];
const output=await mod.buildAIRichResponse({blocks:structuredClone(blocks)});
assert.ok(output&&typeof output==="object");
console.log("RICH_BUILDER_RETURN_KEYS",JSON.stringify(Object.keys(output).sort()));
// Accommodate either documented message container or bare response object.
// Only inspect a synthetic payload; never construct or use a socket.
const candidates=[output];
if(output.richResponseMessage===undefined&&output.submessages)candidates.push({richResponseMessage:output});
let parsed=null;
for(const value of candidates){
 try{
  const p=await mod.getRichResponse(value);
  if(p&&Array.isArray(p.blocks)){parsed=p.blocks;break;}
  if(Array.isArray(p)){parsed=p;break;}
 }catch{}
}
assert.ok(parsed,"public parser could not read the constructed output");
assert.deepEqual(parsed.map(x=>x.type),blocks.map(x=>x.type));
assert.equal(parsed[0].text,blocks[0].text);
assert.equal(parsed[2].text,blocks[2].text);
assert.deepEqual(parsed[1].rows.map(r=>r.cells),blocks[1].rows.map(r=>r.cells));
assert.deepEqual(parsed[1].rows.map(r=>Boolean(r.heading)),[true,false,false]);
console.log("RICH_TABLE_ROUNDTRIP_OK",JSON.stringify({blocks:parsed.length,rows:parsed[1].rows.length,columns:parsed[1].rows[0].cells.length}));
