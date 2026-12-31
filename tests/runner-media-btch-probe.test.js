"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validateMetadata,readBounded}=require("../scripts/altare-btch-probe.cjs");
const meta={name:"btch-downloader",version:"6.4.0",dist:{tarball:"https://registry.npmjs.org/btch-downloader/-/btch-downloader-6.4.0.tgz",integrity:"sha512-"+Buffer.alloc(64).toString("base64")}};
test("registry probe verifies pinned package identity and SHA512 metadata",()=>{
 assert.equal(validateMetadata(meta).length,64);
 assert.throws(()=>validateMetadata({...meta,version:"6.4.1"}),{code:"VERSION_MISMATCH"});
 assert.throws(()=>validateMetadata({...meta,dist:{...meta.dist,tarball:"https://example.invalid/package.tgz"}}),{code:"UNEXPECTED_TARBALL"});
 assert.throws(()=>validateMetadata({...meta,dist:{...meta.dist,integrity:"sha1-fixture"}}),{code:"INTEGRITY_MISSING"});
});
test("registry response is bounded and rejects HTTP errors",async()=>{
 assert.deepEqual(await readBounded(new Response("ok"),2),Buffer.from("ok"));
 await assert.rejects(readBounded(new Response("large"),2),{code:"RESPONSE_TOO_LARGE"});
 await assert.rejects(readBounded(new Response("",{status:503}),2),{code:"HTTP_503"});
});
