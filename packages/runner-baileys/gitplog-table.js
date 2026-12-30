"use strict";
// Independent adapter for the public Gitplog API. Not a fork of Gitplog.
// This module does not import a SDK or access authentication state.
const {normalizeTable}=require("./index");
const credit="Based on @gitplog/GO by Gitplog";
function fail(code){return Object.assign(new Error(code),{code});}
function prepareGitplogTable(input){
 const table=normalizeTable(input);
 // Attribution is retained in source and docs/third-party-credits.md.
 // License section 2 permits the original package name as visible attribution.
 return {table:{...table,footer:"gitplog"}};
}
function createGitplogTableAdapter(socket,{enabled=false}={}){
 const submit=socket?.sendRichAIResponse;
 const available=enabled===true&&typeof submit==="function";
 return Object.freeze({
  capabilities:Object.freeze({available,provider:"gitplog",rendering:"unverified"}),
  async sendTable(jid,input){
   if(typeof jid!=="string"||!(/^\d+@(?:s\.whatsapp\.net|lid)$/.test(jid)||/^\d+(?:-\d+)?@g\.us$/.test(jid)))throw fail("INVALID_CHAT");
   const content=prepareGitplogTable(input);
   if(!available||socket.sendRichAIResponse!==submit)throw fail("GITPLOG_TRANSPORT_UNAVAILABLE");
   // Explicit public method contract, no sender identity or protocol overrides.
   // No raw message or arbitrary options accepted. The SDK owns its transport.
   await submit.call(socket,jid,content);
   return {status:"submitted_unverified",provider:"gitplog"};
  }
 });
}
module.exports={createGitplogTableAdapter,prepareGitplogTable,credit};
