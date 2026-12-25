"use strict";
// Independent adapter contract. No protocol synthesis, identity metadata,
// security-warning changes, session handling, or image fallback.
function fail(code){return Object.assign(new Error(code),{code});}
function cell(value,max){
 if(typeof value==="number"&&Number.isFinite(value))value=String(value);
 if(typeof value==="boolean")value=value?"Ativado":"Desativado";
 if(typeof value!=="string"||!value.trim()||Buffer.byteLength(value,"utf8")>max||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value))throw fail("INVALID_TABLE_CELL");
 return value.trim();
}
function normalizeTable(input){
 if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==3||!["title","headers","rows"].every(k=>Object.hasOwn(input,k)))throw fail("INVALID_TABLE");
 if(!Array.isArray(input.headers)||input.headers.length<2||input.headers.length>5||!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>12)throw fail("INVALID_TABLE_DIMENSIONS");
 const headers=Array.from(input.headers,h=>cell(h,80));
 const rows=Array.from(input.rows,r=>{
  if(!Array.isArray(r)||r.length!==headers.length)throw fail("INVALID_TABLE_DIMENSIONS");
  return Array.from(r,v=>cell(v,240));
 });
 const table={title:cell(input.title,120),headers,rows};
 if(Buffer.byteLength(JSON.stringify(table),"utf8")>12000)throw fail("TABLE_TOO_LARGE");
 return table;
}
function createTableSender(socket,{approved=false}={}){
 // Only a reviewed public transport may be explicitly enabled by the caller.
 // Presence of a function is not evidence of iOS rendering.
 const available=approved===true&&typeof socket?.sendInteractiveTable==="function";
 const capabilities=Object.freeze({nativeTableMethod:available,rendering:"unverified"});
 return Object.freeze({capabilities,async sendTable(jid,input){
  if(typeof jid!=="string"||!(/^\d+@(?:s\.whatsapp\.net|lid)$/.test(jid)||/^\d+(?:-\d+)?@g\.us$/.test(jid)))throw fail("INVALID_CHAT");
  const data=normalizeTable(input);
  if(!available)throw fail("NATIVE_TABLE_TRANSPORT_UNAVAILABLE");
  // Exactly one call. Never retry uncertain delivery or bypass client validation.
  await socket.sendInteractiveTable(jid,data);
  return {status:"submitted_unverified"};
 }});
}
module.exports={normalizeTable,createTableSender};
