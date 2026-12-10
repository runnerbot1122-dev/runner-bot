"use strict";
// Dedicated development/CI host only. Never import into the WhatsApp message handler.
const {runDraftTests,runPythonDraft}=require("./ai-test-runner");
const crypto=require("node:crypto");
const {decodeTest}=require("../src/utils/aiCommandTest");
async function runConsoleDraft(draft){
    if(!draft||!["javascript","javascript_async","python","command_test"].includes(draft.language)||typeof draft.source!=="string"||!draft.source.trim()||Buffer.byteLength(draft.source)>16384||draft.source.includes("\0")||Buffer.from(draft.source,"utf8").toString("utf8")!==draft.source)throw Error("invalid_draft");
    if(crypto.createHash("sha256").update(draft.source,"utf8").digest("hex")!==draft.hash)throw Error("draft_conflict");
    if(draft.language==="python")return runPythonDraft(draft.source);
    if(draft.language==="command_test"){
        const {source,cases}=decodeTest(draft.source);
        const testSource=[
            'const test=require("node:test");',
            'const assert=require("node:assert/strict");',
            'const cases='+JSON.stringify(cases)+';',
            'const command=require("./source.cjs");',
            'test("command export contract",()=>{assert.equal(typeof command,"object");assert.ok(command);assert.equal(typeof command.execute,"function");assert.ok(typeof command.name==="string"&&command.name.trim()||Array.isArray(command.name)&&command.name.length&&command.name.every(n=>typeof n==="string"&&n.trim()));});',
            'for(const [index,c] of cases.entries())test("command case "+(index+1),async()=>{const replies=[];const reply=async text=>{assert.equal(typeof text,"string");replies.push({type:"text",text});};const replyMenu=async menu=>{replies.push({type:"menu",menu:structuredClone(menu)});};const replyMedia=async media=>{replies.push({type:"media",media:structuredClone(media)});};const ctx=Object.freeze({args:Object.freeze([...c.args]),command:Array.isArray(command.name)?command.name[0]:command.name,prefix:"7",isGroup:true,isOwner:false,isAdmin:false,reply,replyNYX:reply,replyMenu,replyMedia,react:async()=>{}});await command.execute(ctx);assert.deepEqual(replies,Object.hasOwn(c,"expectedReplies")?c.expectedReplies:[Object.hasOwn(c,"expectedMenu")?{type:"menu",menu:c.expectedMenu}:Object.hasOwn(c,"expectedMedia")?{type:"media",media:c.expectedMedia}:{type:"text",text:c.expected}]);});'
        ].join("\n");
        return runDraftTests(source,testSource);
    }
    if(draft.language==="javascript_async"){
        // Async execution stays inside the existing isolated Docker test process.
        // No live socket, chat identity, or bot credentials are supplied.
        const harness='const test=require("node:test");const fs=require("node:fs");const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;test("async console draft",async()=>{const source=fs.readFileSync("/tmp/source.cjs","utf8");const fn=new AsyncFunction(source);const value=await fn();if(value!==undefined)console.log(value);});';
        return runDraftTests(draft.source,harness);
    }
    // A fixed test loads the draft only inside the existing isolated worker.
    return runDraftTests(draft.source,'const test=require("node:test");test("console draft",async()=>{await require("./source.cjs");});');
}
module.exports={runConsoleDraft};
