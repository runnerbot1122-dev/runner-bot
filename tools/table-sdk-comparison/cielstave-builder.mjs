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
console.log("RICH_BUILDER_IMPORTED");
// The package documents getRichResponse as a root export, not as a member of the builder module.
// Locate declarations before trying the documented public import.
const declarations=[];
function scan(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())scan(p);else if(e.isFile()&&e.name.endsWith(".d.ts")&&fs.statSync(p).size<2*1024*1024){const src=fs.readFileSync(p,"utf8");if(/\bgetRichResponse\b/.test(src))declarations.push(path.relative(root,p));}}}
scan(path.join(root,"lib"));
console.log("RICH_PARSER_DECLARATIONS",JSON.stringify(declarations));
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
const serialized=JSON.stringify(output);
for(const value of ["Comparativo de estudo","Linguagem","Finalidade","JavaScript","Web","Python","Automação","Dados fictícios para teste."])assert.ok(serialized.includes(value),"builder dropped fixture value: "+value);
console.log("RICH_BUILDER_FIXTURE_VALUES_OK");
const publicApi=await import("@cielstave/baileys");
assert.equal(typeof publicApi.getRichResponse,"function");
console.log("RICH_PUBLIC_PARSER_IMPORTED");
const candidates=[output,{message:output}];
if(output.richResponseMessage===undefined&&output.submessages)candidates.push({richResponseMessage:output},{message:{richResponseMessage:output}});
let parsed=null;
for(const value of candidates){
 try{
  const p=await publicApi.getRichResponse(value);
  if(p&&typeof p==="object")console.log("RICH_PARSED_KEYS",JSON.stringify(Object.keys(p).sort()));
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
