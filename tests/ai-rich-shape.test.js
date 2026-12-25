"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {inspectQuoted,formatShape}=require("../src/utils/aiRichShape");
const quote=q=>({extendedTextMessage:{contextInfo:{quotedMessage:q}}});
test("no quote",()=>assert.equal(inspectQuoted({}).status,"no_quote"));
test("ordinary image is not rich",()=>assert.deepEqual(inspectQuoted(quote({imageMessage:{caption:"PRIVATE"}})).path,["imageMessage"]));
test("classic wrapper shape and no private cell data",()=>{
 const r=inspectQuoted(quote({botForwardedMessage:{message:{richResponseMessage:{submessages:[{tableMetadata:{title:"PRIVATE"}}],contextInfo:{forwardedNewsletterMessageInfo:{newsletterName:"PRIVATE"}}}}}}));
 assert.equal(r.tableBlocks,1);assert.equal(r.channel,true);assert.ok(!formatShape(r).includes("PRIVATE"));
});
test("unified metadata is summarized using fixed names",()=>{
 const data=Buffer.from(JSON.stringify({__typename:"GenAIUnifiedResponse",sections:[{__typename:"GenAIUnifiedResponseSection",view_model:{primitive:{__typename:"GenATableUXPrimitive",rows:["PRIVATE"]}}},{view_model:{primitive:{__typename:"PRIVATE"}}}]}));
 const r=inspectQuoted(quote({richResponseMessage:{unifiedResponse:{data}}}));
 assert.deepEqual(r.primitives,["GenATableUXPrimitive","other"]);assert.equal(r.sectionTypes,1);assert.ok(!formatShape(r).includes("PRIVATE"));
});
test("edit envelope is reported without replay",()=>{
 const r=inspectQuoted(quote({protocolMessage:{editedMessage:{richResponseMessage:{}}}}));
 assert.deepEqual(r.path,["protocolMessage.editedMessage","richResponseMessage"]);
});
test("malformed and oversized JSON remain unavailable",()=>{
 for(const data of [Buffer.from("{"),Buffer.alloc(65537)])assert.equal(inspectQuoted(quote({richResponseMessage:{unifiedResponse:{data}}})).unifiedParse,"unavailable");
});
test("depth bounded even on cyclic input",()=>{
 const node={};node.ephemeralMessage={message:node};assert.equal(inspectQuoted(quote(node)).status,"depth_limit");
});
