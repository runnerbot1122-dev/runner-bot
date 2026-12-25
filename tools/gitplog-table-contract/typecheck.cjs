"use strict";
const fs=require("node:fs");
const cp=require("node:child_process");
const path=require("node:path");
const assert=require("node:assert/strict");
const lock=JSON.parse(fs.readFileSync("package-lock.json","utf8"));
const sdk=lock.packages["node_modules/gitplog"];
assert.equal(sdk.version,"1.1.1");
assert.equal(sdk.integrity,"sha512-LgJcyWAKMWGxaxGt7D6pouAbawNWp4N9aYuHrgCQ7ys8vPtbjiKz+/F8cb92UjLVu0PToRTJzv+v4SZa6V3W6Q==");
const compiler=path.resolve(process.argv[2]);
const pre='import makeWASocket from "gitplog";\ntype Content = Parameters<ReturnType<typeof makeWASocket>["sendRichAIResponse"]>[1];\n';
const data={title:"Runner table contract",headers:["Item","Status"],rows:[["A","OK"]],footer:"Based on @gitplog/GO by Gitplog"};
const trials={
 current_table:{table:data},
 sections_flat:{sections:[{type:"table",...data}]},
 sections_nested:{sections:[{type:"table",table:data}]},
 invalid_control:12345,
};
const result={};
for(const [name,value] of Object.entries(trials)){
 const source=path.join(process.cwd(),"contract-fixture.mts");
 fs.writeFileSync(source,pre+"const fixture: Content = "+JSON.stringify(value)+";\nvoid fixture;\n");
 const r=cp.spawnSync(process.execPath,[compiler,"--noEmit","--strict","--skipLibCheck","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2022","--pretty","false",source],{encoding:"utf8",timeout:45000});
 if(r.error)throw r.error;
 const output=(r.stdout||"")+"\n"+(r.stderr||"");
 const diagnostics=[...output.matchAll(/error TS(\d+)/g)].map(m=>Number(m[1]));
 const setupError=output.split("\n").some(l=>/contract-fixture\.mts\([12],/.test(l)||/TS2307|TS2688/.test(l));
 result[name]={accepted:r.status===0,diagnostics,setupError};
 if(setupError)throw Error("PUBLIC_TYPE_RESOLUTION_FAILED "+JSON.stringify(result[name]));
 console.log("TABLE_TYPE_TRIAL",name,JSON.stringify(result[name]));
}
fs.rmSync("contract-fixture.mts",{force:true});
assert.equal(result.invalid_control.accepted,false,"SDK type accepts invalid scalar; cannot infer contract");
fs.writeFileSync("table-type-results.json",JSON.stringify(result,null,2)+"\n");
console.log("TABLE_TYPE_CHECK_COMPLETE");
