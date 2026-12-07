"use strict";
// Dedicated development/CI host only. Never import into the WhatsApp message handler.
const {runDraftTests,runPythonDraft}=require("./ai-test-runner");
const crypto=require("node:crypto");
async function runConsoleDraft(draft){
    if(!draft||!["javascript","python"].includes(draft.language)||typeof draft.source!=="string"||!draft.source.trim()||Buffer.byteLength(draft.source)>16384||draft.source.includes("\0")||Buffer.from(draft.source,"utf8").toString("utf8")!==draft.source)throw Error("invalid_draft");
    if(crypto.createHash("sha256").update(draft.source,"utf8").digest("hex")!==draft.hash)throw Error("draft_conflict");
    if(draft.language==="python")return runPythonDraft(draft.source);
    // A fixed test loads the draft only inside the existing isolated worker.
    return runDraftTests(draft.source,'const test=require("node:test");test("console draft",async()=>{await require("./source.cjs");});');
}
module.exports={runConsoleDraft};
