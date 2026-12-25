"use strict";
const fs=require("node:fs");
const cp=require("node:child_process");
const assert=require("node:assert/strict");
const variant=process.env.VARIANT;
assert.ok(["fresh-parent-lock","latest-html-stack"].includes(variant));
assert.equal(fs.existsSync("package-lock.json"),false,"only disposable clean resolution");
const pkg=JSON.parse(fs.readFileSync("package.json","utf8"));
assert.deepEqual(pkg.dependencies,{gitplog:"1.1.1"});
const names=["cheerio","link-preview-js","cheerio-select","css-select","css-what","domutils","htmlparser2","parse5","parse5-htmlparser2-tree-adapter","parse5-parser-stream"];
const registry={};
for(const name of names){
 const v=JSON.parse(cp.execFileSync("npm",["view",name+"@latest","version","--json"],{encoding:"utf8",timeout:45000}));
 assert.equal(typeof v,"string");
 assert.match(v,/^\d+\.\d+\.\d+$/);
 registry[name]=v;
}
fs.writeFileSync("registry-versions.json",JSON.stringify(registry,null,2)+"\n");
pkg.overrides=variant==="fresh-parent-lock"?{cheerio:registry.cheerio,"link-preview-js":registry["link-preview-js"]}:registry;
fs.writeFileSync("package.json",JSON.stringify(pkg,null,2)+"\n");
console.log("FRESH_EXACT_OVERRIDES",JSON.stringify(pkg.overrides));
