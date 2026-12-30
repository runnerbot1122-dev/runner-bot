"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {makeLogTable,sendLogTable}=require("../src/utils/altareLogTable");
const e=(event,time="2026-12-30T08:12:27.859Z")=>({event,time});
test("manager log uses explicit Brasília timezone and known event labels",()=>{
 const t=makeLogTable([e("boot"),e("ready","2026-12-30T08:12:31.926Z"),e("update_applied")]);
 assert.deepEqual(t.headers,["Date / Time","Event"]);
 assert.match(t.rows[0][0],/30\/12.*05:12:27/);
 assert.deepEqual(t.rows.map(r=>r[1]),["BOOT","READY","UPDATE APPLIED"]);
});
test("filters arbitrary event data, invalid dates and bounds native table size",()=>{
 const t=makeLogTable([...Array.from({length:20},()=>e("ready")),e("secret_data"),e("boot","2026-02-30T00:00:00Z"),null]);
 assert.equal(t.rows.length,12);assert.ok(t.rows.every(r=>r[1]==="READY"));
});
test("native table submits once and does not retry on uncertain delivery",async()=>{
 let calls=0;
 const ctx={chat:"123-456@g.us",sock:{sendMessage:async()=>{}},reply:async()=>{throw Error("unexpected fallback");}};
 await assert.rejects(sendLogTable(ctx,[e("boot")],{send:async(c,t)=>{assert.equal(c,ctx);assert.equal(t.rows[0][1],"BOOT");calls++;throw Error("uncertain");}}),/uncertain/);
 assert.equal(calls,1);
});
test("empty log and no socket remain readable",async()=>{
 const replies=[],ctx={reply:async s=>replies.push(s)};
 await sendLogTable(ctx,[]);await sendLogTable(ctx,[e("ready")]);
 assert.match(replies[0],/Nenhum evento/);assert.match(replies[1],/READY/);
});
