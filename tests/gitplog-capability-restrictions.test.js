"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {probeGitplogCapabilities}=require("../src/utils/gitplogCapabilities");
const {formatCapabilities}=require("../src/utils/aiMessageCapabilities");

test("Gitplog reports MiniApp and rich HTML as unapproved even if a provider probe claims encoding",async()=>{
 const sdk={sendMiniApp(){throw Error("must not execute");},sendRichHtmlMessage(){throw Error("must not execute");}};
 const r=await probeGitplogCapabilities({baileys:sdk,now:()=>Date.parse("2026-12-26T00:00:00Z"),probe:async()=>({miniApp:"encoded",richHtml:"encoded",delivery:"delivered"}),verify:async()=>({supported:true})});
 assert.equal(r.miniApp,"blocked_external_trust");
 assert.equal(r.richHtml,"not_approved");
 assert.equal(r.pollCombined,"encoded");
 assert.equal(r.delivery,"not_tested");
 assert.ok(Object.isFrozen(r));
 const formatted=formatCapabilities(r);
 assert.match(formatted,/MiniApp: não aprovado \(dependência externa\)/);
 assert.match(formatted,/Rich HTML: não aprovado/);
 assert.match(formatted,/Nenhuma mensagem de teste enviada/);
});

test("ordinary Baileys capability report does not acquire Gitplog-only restrictions",()=>{
 const formatted=formatCapabilities({basicPoll:"encoded",delivery:"not_tested"});
 assert.match(formatted,/Enquete simples: codificação verificada/);
 assert.doesNotMatch(formatted,/MiniApp|Rich HTML/);
});
