"use strict";
// Offline-only adapter for synthetic table fixtures. No socket, session, relay,
// identity metadata, automatic transport registration or client-support claim.
const {normalizeTable}=require("./index");
const {isDeepStrictEqual}=require("node:util");
function fail(code){return Object.assign(Error(code),{code});}
function createOfflineRichBuilder({build,parse,codec}={}){
 if(typeof build!=="function"||typeof parse!=="function"||!["fromObject","encode","decode"].every(k=>typeof codec?.[k]==="function"))throw fail("INVALID_OFFLINE_DEPENDENCIES");
 const footer="Teste offline de compatibilidade.";
 async function verify(message,expected){
  const result=await parse({message});
  if(!Array.isArray(result?.blocks))throw fail("RICH_PARSER_UNAVAILABLE");
  const actual=result.blocks.map(b=>b.type==="text"?{type:b.type,text:b.text}:b.type==="table"&&Array.isArray(b.rows)?{type:b.type,rows:b.rows.map(r=>({cells:r.cells,heading:Boolean(r.heading)}))}:null);
  if(!isDeepStrictEqual(actual,expected))throw fail("RICH_CONTENT_MISMATCH");
 }
 return Object.freeze({mode:"offline_only",async prepare(input){
  const table=normalizeTable(input);
  const expected=[{type:"text",text:table.title},{type:"table",rows:[{cells:table.headers,heading:true},...table.rows.map(cells=>({cells,heading:false}))]},{type:"text",text:footer}];
  const content=await build({blocks:structuredClone(expected)});
  if(!content||typeof content!=="object"||Object.keys(content).length!==1||!content.richResponseMessage)throw fail("INVALID_RICH_CONTAINER");
  await verify(content,expected);
  const bytes=Buffer.from(codec.encode(codec.fromObject(content)).finish());
  if(!bytes.length||bytes.length>65536)throw fail("RICH_WIRE_SIZE_LIMIT");
  const decoded=codec.decode(bytes);
  await verify(decoded,expected);
  // Return evidence, not a sendable message or transport handle.
  return Object.freeze({status:"offline_verified",clientRendering:"unverified",bytes:bytes.length,blocks:expected.length,rows:table.rows.length+1,columns:table.headers.length});
 }});
}
module.exports={createOfflineRichBuilder};
