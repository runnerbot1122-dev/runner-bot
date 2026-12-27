"use strict";
// Model proposes data, never spreadsheet formulas, filenames or executable content.
const MAX_ROWS=100,MAX_COLS=12,MAX_CELL=300,MAX_OUTPUT=12000;
const plain=o=>o&&Object.getPrototypeOf(o)===Object.prototype;
function invalid(){return Object.assign(Error("Invalid table data"),{code:"artifact_table_invalid"});}
function safeString(value,max=MAX_CELL){
 if(typeof value!=="string"||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value))throw invalid();
 return value;
}
function normalizeTable(value){
 if(!plain(value)||Object.keys(value).length!==2||!Object.hasOwn(value,"columns")||!Object.hasOwn(value,"rows")||!Array.isArray(value.columns)||value.columns.length<1||value.columns.length>MAX_COLS||!Array.isArray(value.rows)||value.rows.length>MAX_ROWS)throw invalid();
 const columns=value.columns.map(v=>{
  const label=safeString(v,100).trim();
  if(!label||/[\r\n\t]/u.test(label))throw invalid();
  return label;
 });
 if(new Set(columns.map(x=>x.normalize("NFKC").toLowerCase())).size!==columns.length)throw invalid();
 const rows=value.rows.map(row=>{
  if(!Array.isArray(row)||row.length!==columns.length)throw invalid();
  return row.map(cell=>{
   if(cell===null||typeof cell==="boolean")return cell;
   if(typeof cell==="number"&&Number.isFinite(cell)&&Math.abs(cell)<=Number.MAX_SAFE_INTEGER)return Object.is(cell,-0)?0:cell;
   return safeString(cell);
  });
 });
 return {columns,rows};
}
function parseTable(raw){
 if(typeof raw!=="string"||!raw.trim()||raw.length>MAX_OUTPUT)throw invalid();
 const clean=raw.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i,"$1");
 let parsed;try{parsed=JSON.parse(clean);}catch{throw invalid();}
 return normalizeTable(parsed);
}
// Quote every field and double embedded quotes. Treat formula-shaped strings
// as literal text even when a spreadsheet opens the file automatically.
function csvCell(cell){
 let value=cell===null?"":String(cell);
 if(typeof cell==="string"&&(/^[\s\u200b-\u200f\u2028\u2029\u2060\ufeff]*[=+\-@]/u.test(value)||/^[\t\r\n]/.test(value)))value="'"+value;
 return '"'+value.replace(/"/g,'""')+'"';
}
function serializeTable(value,format){
 const table=normalizeTable(value);
 let text;
 if(format==="csv")text=[table.columns,...table.rows].map(row=>row.map(csvCell).join(",")).join("\r\n")+"\r\n";
 else if(format==="json")text=JSON.stringify(table,null,2);
 else throw invalid();
 if(text.length>MAX_OUTPUT||Buffer.byteLength(text,"utf8")>MAX_OUTPUT*4)throw invalid();
 return text;
}
// Keep a small immutable representation of the validated original values,
// not a CSV reconstruction (which would lose types and escape information).
function rememberTable(result,text){
 if(!result||!["csv","json"].includes(result.format))return null;
 const value=normalizeTable(result.table);
 if(serializeTable(value,result.format)!==text)throw invalid();
 const source=JSON.stringify(value);
 if(source.length>MAX_OUTPUT)throw invalid();
 return {tableFormat:result.format,tableSource:source};
}
function recoverTable(reference){
 if(!reference||!["csv","json"].includes(reference.tableFormat))return null;
 const value=parseTable(reference.tableSource);
 if(serializeTable(value,reference.tableFormat)!==reference.answer)throw invalid();
 return value;
}
module.exports={parseTable,normalizeTable,serializeTable,rememberTable,recoverTable,MAX_ROWS,MAX_COLS};
