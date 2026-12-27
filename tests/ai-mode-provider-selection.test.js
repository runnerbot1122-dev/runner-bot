"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const path=require("node:path");
test("continuous mode exposes explicit Gemini, OpenRouter and NVIDIA provider choices",()=>{
 const s=readFileSync(path.join(__dirname,"../src/commands/ia/modoia.js"),"utf8");
 assert.match(s, /const provider = \["gemini", "groq", "claude", "openrouter", "nvidia"\]/);
 assert.match(s, /\["on", "ligar", "ativar", "1", "gemini", "groq", "claude", "openrouter", "nvidia"\]/);
});
