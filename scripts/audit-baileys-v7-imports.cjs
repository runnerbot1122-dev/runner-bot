"use strict";
// Inventory CommonJS call sites without importing any application modules.
const fs=require("node:fs");
const path=require("node:path");
const {parseScript}=require("meriyah");
const sdk=require("@whiskeysockets/baileys");
const root=process.cwd(),name="@whiskeysockets/baileys",refs=new Map(),dynamic=[],unparsed=[];
const isRequire=n=>n?.type==="CallExpression"&&n.callee?.type==="Identifier"&&n.callee.name==="require"&&n.arguments?.length===1&&n.arguments[0].type==="Literal"&&n.arguments[0].value===name;
function add(k,file){
    if(typeof k!=="string")return;
    if(!refs.has(k))refs.set(k,new Set());
    refs.get(k).add(file);
}
function scan(file){
    const rel=path.relative(root,file);
    let ast;
    try{ast=parseScript(fs.readFileSync(file,"utf8"),{next:true,webcompat:true});}
    catch{unparsed.push(rel);return;}
    const aliases=new Set();
    function walk(node,visit){
        if(!node||typeof node!=="object")return;
        if(typeof node.type==="string")visit(node);
        for(const [key,value] of Object.entries(node)){
            if(key==="loc"||key==="range")continue;
            if(Array.isArray(value))for(const x of value)walk(x,visit);
            else if(value&&typeof value==="object")walk(value,visit);
        }
    }
    walk(ast,n=>{
        if(n.type!=="VariableDeclarator"||!isRequire(n.init))return;
        if(n.id.type==="Identifier")aliases.add(n.id.name);
        if(n.id.type==="ObjectPattern")for(const p of n.id.properties){
            if(p.type==="Property"&&!p.computed)add(p.key.name??p.key.value,rel);
            else dynamic.push(rel);
        }
    });
    walk(ast,n=>{
        if(n.type!=="MemberExpression"||!(isRequire(n.object)||n.object?.type==="Identifier"&&aliases.has(n.object.name)))return;
        if(!n.computed)add(n.property.name,rel);
        else if(n.property.type==="Literal")add(n.property.value,rel);
        else dynamic.push(rel);
    });
}
function walkFiles(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
        const p=path.join(dir,entry.name);
        if(entry.isDirectory()&&!["sessions","storage","node_modules","database"].includes(entry.name))walkFiles(p);
        else if(entry.isFile()&&entry.name.endsWith(".js"))scan(p);
    }
}
walkFiles(path.join(root,"src"));
if(fs.existsSync(path.join(root,"index.js")))scan(path.join(root,"index.js"));
const imports=[...refs].sort(([a],[b])=>a.localeCompare(b)).map(([key,files])=>({key,available:Object.hasOwn(sdk,key),files:[...files].sort()}));
const missing=imports.filter(x=>!x.available);
console.log(JSON.stringify({staticExports:imports.length,missing,unparsed,dynamic:[...new Set(dynamic)].sort(),notes:"Static inventory only: dynamic calls, SDK behavior, and nested proto APIs require separate tests."},null,2));
if(missing.length)process.exitCode=1;
