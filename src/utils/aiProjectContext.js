"use strict";
// Reviewed interface summary, not a dump of source files or runtime state.
// Keep the contract in sync with loader.js, handler.js and commandRunner.js.
const manifest=require("../../package.json");
const lock=require("../../package-lock.json");
function projectContext(){
    if(manifest.type!=="commonjs"||lock.lockfileVersion!==3||lock.packages?.[""]?.dependencies?.["@whiskeysockets/baileys"]!==manifest.dependencies?.["@whiskeysockets/baileys"])throw Error("project_context_mismatch");
    const baileys=lock.packages?.["node_modules/@whiskeysockets/baileys"]?.version;
    if(typeof baileys!=="string"||! /^\d+\.\d+\.\d+$/.test(baileys))throw Error("project_context_mismatch");
    return {
        schemaVersion:1,
        moduleSystem:"CommonJS",
        dependencies:{baileys:{package:"@whiskeysockets/baileys",lockedVersion:baileys}},
        commandContract:{
            directories:["src/commands/member","src/commands/menu"],
            export:"module.exports = { name, description, execute: async (ctx) => { ... } }",
            name:"string or array of aliases; normalized to lowercase; first registered alias wins",
            category:"Inferred from directory if absent. Omit explicit category; do not request privileged categories.",
            execute:"async function taking the existing trusted ctx object",
            context:{
                args:"array of argument strings",
                command:"resolved command name",
                prefix:"configured command prefix",
                isGroup:"boolean",
                isOwner:"trusted boolean; never modify",
                isAdmin:"trusted boolean; never modify",
                reply:"await ctx.reply(text)",
                replyNYX:"await ctx.replyNYX(text, 'bot' or 'user')",
                react:"await ctx.react(emoji)",
                replyMedia:"await ctx.replyMedia({kind: \"image\", fixture: \"menu-image\", caption: string}) or {kind: \"audio\", fixture: \"menu-audio\"} or {kind: \"document\", fileName: \"name.txt\", text: string} or {kind: \"video\", fixture: \"menu-video\", caption: string} or {kind: \"sticker\", fixture: \"menu-image\"} or {kind: \"audio-document\", fixture: \"menu-audio\", fileName: \"name.mp3\"}. Fixed bot-owned sample assets; documents UTF-8, max 600 bytes. No URLs, paths, external binaries or arbitrary MIME. Tests compare descriptors, not live delivery.",
                replyMenu:"await ctx.replyMenu({text: string, buttons: [{id: string, label: string}]}); 1–3 quick replies, unique lowercase ids [a-z][a-z0-9_-]{0,39}; each click re-enters the same command with ctx.args[0] equal to id. Alternatively use {text:string, buttonText:string, rows:[{id:string,label:string,description:string}]} for a selectable list of 2–5 options. Each selected row uses the same action contract. Do not combine buttons and rows. No arbitrary command targets. Simulation only validates the emitted payload and action branch, not delivery."
            },
            argumentNote:"The normal command runner converts first-argument on/off aliases to 1/0 for most commands.",
            usage:"Use ctx.prefix instead of a hardcoded prefix. Validate arguments, await replies, and handle expected errors. For an interactive menu use replyMenu and handle each action in ctx.args[0]; do not invent native-flow helpers.",
            example:"module.exports = { name: 'exemplo', description: 'Mostra uma mensagem', execute: async (ctx) => { await ctx.reply('Exemplo'); } };"
        },
        boundaries:["Generate only the requested draft. Use reviewed context methods for replies. Do not invent helper imports or modify trusted identity, permissions, loader or configuration.","No direct socket, network calls, file access, new dependencies or administrative actions in this initial draft workflow.","No loaded command inventory, private source, session data, secrets or deployment information is included. Check alias collisions and functionality before publishing."],
        evidence:["package.json","package-lock.json","src/core/loader.js","src/core/handler.js","src/core/commandRunner.js","src/commands/member/dado.js","src/commands/member/ping.js","src/commands/menu/menuia.js"]
    };
}
module.exports={projectContext};
