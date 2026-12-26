import assert from "node:assert/strict";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {createRequire} from "node:module";
import {isDeepStrictEqual} from "node:util";
const require=createRequire(import.meta.url);
const {buildTable,buildNativeTableCandidate}=require("./existing/aiRichTable.js");
const official=await import("@whiskeysockets/baileys");
const candidate=await import("@cielstave/baileys");
const builder=await import(pathToFileURL(path.resolve("node_modules/@cielstave/baileys/lib/Extensions/rich-response.js")));
const codec=official.proto.Message;
const table={title:"Comparativo de estudo",headers:["Linguagem","Finalidade"],rows:[["JavaScript","Web"],["Python","Automação"]]};
const blocks=[{type:"text",text:table.title},{type:"table",rows:[{cells:table.headers,heading:true},...table.rows.map(cells=>({cells,heading:false}))]}];
const direct=await builder.buildAIRichResponse({blocks:structuredClone(blocks)});
const previousDirect=buildTable(table);
const previousWrapped=buildNativeTableCandidate(table,codec);
const samples=[["alternative_direct",direct],["existing_direct",previousDirect],["existing_wrapped",previousWrapped]];
function wire(value){return Buffer.from(codec.encode(codec.fromObject(value)).finish());}
function shape(value){
 const direct=value.richResponseMessage;
 const wrapped=value.botForwardedMessage?.message?.richResponseMessage;
 const rich=direct||wrapped;
 assert.ok(rich);
 const rows=rich.submessages?.filter(x=>x.tableMetadata).flatMap(x=>x.tableMetadata.rows||[])||[];
 return {container:direct?"direct":"wrapped",blocks:rich.submessages?.length||0,tableRows:rows.length,tableColumns:rows[0]?.items?.length||0,headingRows:rows.filter(r=>r.isHeading===true).length,hasUnified:Boolean(rich.unifiedResponse?.data?.length),hasContext:Boolean(rich.contextInfo)};
}
for(const [name,value] of samples){
 const bytes=wire(value);
 const decoded=codec.decode(bytes);
 const info=shape(decoded);
 assert.equal(info.tableRows,3);assert.equal(info.tableColumns,2);assert.equal(info.headingRows,1);
 console.log("RICH_STRUCTURE_COMPARISON",JSON.stringify({name,bytes:bytes.length,...info}));
}
const a=wire(direct),b=wire(previousDirect);
const parse=async value=>{
 const p=await candidate.getRichResponse({message:codec.decode(wire(value))});
 return p?.blocks?.map(b=>b.type==="table"?{type:b.type,rows:b.rows.map(r=>({cells:r.cells,heading:Boolean(r.heading)}))}:{type:b.type,text:b.text})??null;
};
const want=await parse(direct);
assert.deepEqual(want,blocks);
const earlier=await parse(previousDirect);
console.log("RICH_EXISTING_DIRECT_EQUIVALENCE",JSON.stringify({byteIdentical:a.equals(b),contentEquivalent:isDeepStrictEqual(want,earlier),clientRendering:"unverified"}));
// A difference or equality is a finding, not a reason to manufacture
// identity metadata or alter security checks. No socket or network is used.
