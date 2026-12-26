import assert from "node:assert/strict";
import path from "node:path";
import {pathToFileURL} from "node:url";
import adapter from "./runner-baileys/offline-rich-builder.js";
const official=await import("@whiskeysockets/baileys");
const candidate=await import("@cielstave/baileys");
const builder=await import(pathToFileURL(path.resolve("node_modules/@cielstave/baileys/lib/Extensions/rich-response.js")));
const prepare=adapter.createOfflineRichBuilder({build:builder.buildAIRichResponse,parse:candidate.getRichResponse,codec:official.proto.Message});
const cases=[
 {title:"Comparativo",headers:["Linguagem","Finalidade"],rows:[["JavaScript","Web"],["Python","Automação"]]},
 {title:"Relatório",headers:["Item","Estado","Valor","Unidade","Nota"],rows:[["Teste A",true,12,"MiB","válido"],["Teste B",false,0,"ms","não medido"]]},
 {title:"Limite de linhas",headers:["Item","Estado"],rows:Array.from({length:12},(_,i)=>["Linha "+(i+1),"OK"])}
];
for(const [i,input] of cases.entries()){
 const r=await prepare.prepare(input);
 assert.equal(r.status,"offline_verified");
 assert.equal(r.rows,input.rows.length+1);
 assert.equal(r.columns,input.headers.length);
 console.log("RUNNER_OFFLINE_RICH_ADAPTER_OK",JSON.stringify({fixture:i+1,...r}));
}
await assert.rejects(prepare.prepare({title:"Invalid",headers:["A","B"],rows:[["a"]]}),{code:"INVALID_TABLE_DIMENSIONS"});
console.log("RUNNER_OFFLINE_RICH_ADAPTER_COMPLETE");
