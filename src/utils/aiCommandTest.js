"use strict";
const crypto=require("node:crypto");
const {normalizeResult}=require("./aiConsoleResult");
const SUITE="command-replies-v1";
const hash=s=>crypto.createHash("sha256").update(s,"utf8").digest("hex");
function exact(o,keys){return o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));}
function str(s,max){return typeof s==="string"&&Buffer.byteLength(s)<=max&&!s.includes("\0")&&Buffer.from(s,"utf8").toString("utf8")===s;}
function validateList(menu){
    if(!exact(menu,["text","buttonText","rows"])||!str(menu.text,500)||!menu.text.trim()||!str(menu.buttonText,40)||!menu.buttonText.trim()||!Array.isArray(menu.rows)||menu.rows.length<2||menu.rows.length>5)throw Error("invalid_menu");
    const rows=Array.from(menu.rows,b=>{
        if(!exact(b,["id","label","description"])||typeof b.id!=="string"||!/^[a-z][a-z0-9_-]{0,39}$/.test(b.id)||!str(b.label,60)||!b.label.trim()||!str(b.description,100)||/[\u0000-\u001f\u007f]/u.test(b.label+b.description))throw Error("invalid_menu");
        return {id:b.id,label:b.label,description:b.description};
    });
    if(new Set(rows.map(b=>b.id)).size!==rows.length)throw Error("invalid_menu");
    return {text:menu.text,buttonText:menu.buttonText,rows};
}
function menuActions(menu){return menu.rows||menu.buttons;}
function validateMenu(menu){
    if(exact(menu,["text","buttonText","rows"]))return validateList(menu);
    if(!exact(menu,["text","buttons"])||!str(menu.text,800)||!menu.text.trim()||!Array.isArray(menu.buttons)||menu.buttons.length<1||menu.buttons.length>3)throw Error("invalid_menu");
    const buttons=menu.buttons.map(b=>{
        if(!exact(b,["id","label"])||typeof b.id!=="string"||!/^[a-z][a-z0-9_-]{0,39}$/.test(b.id)||!str(b.label,80)||!b.label.trim()||/[\u0000-\u001f\u007f]/u.test(b.label))throw Error("invalid_menu");
        return {id:b.id,label:b.label};
    });
    if(new Set(buttons.map(b=>b.id)).size!==buttons.length)throw Error("invalid_menu");
    return {text:menu.text,buttons};
}
// A compact declarative reply, never a URL, filesystem path, MIME supplied by the model or arbitrary binary.
function validateMedia(media){
    const clean=(s,max)=>str(s,max)&&!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u.test(s);
    if(exact(media,["kind","fixture","caption"])&&media.kind==="image"&&media.fixture==="menu-image"&&clean(media.caption,300))return {kind:"image",fixture:"menu-image",caption:media.caption};
    if(exact(media,["kind","fixture"])&&media.kind==="audio"&&media.fixture==="menu-audio")return {kind:"audio",fixture:"menu-audio"};
    if(exact(media,["kind","fixture","caption"])&&media.kind==="video"&&media.fixture==="menu-video"&&clean(media.caption,300))return {kind:"video",fixture:"menu-video",caption:media.caption};
    if(exact(media,["kind","fixture"])&&media.kind==="sticker"&&media.fixture==="menu-image")return {kind:"sticker",fixture:"menu-image"};
    if(exact(media,["kind","fixture","fileName"])&&media.kind==="audio-document"&&media.fixture==="menu-audio"&&typeof media.fileName==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}\.mp3$/.test(media.fileName))return {kind:"audio-document",fixture:"menu-audio",fileName:media.fileName};
    if(exact(media,["kind","fileName","text"])&&media.kind==="document"&&typeof media.fileName==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}\.txt$/.test(media.fileName)&&clean(media.text,600)&&media.text.trim()&&JSON.stringify(media).length<=1100)return {kind:"document",fileName:media.fileName,text:media.text};
    throw Error("invalid_media");
}
function validateReplies(replies){
    if(!Array.isArray(replies)||replies.length<2||replies.length>4)throw Error("invalid_test_cases");
    const result=Array.from(replies,r=>{
        if(exact(r,["type","text"])&&r.type==="text"&&str(r.text,500)&&r.text.trim())return {type:"text",text:r.text};
        if(exact(r,["type","media"])&&r.type==="media")return {type:"media",media:validateMedia(r.media)};
        throw Error("invalid_test_cases");
    });
    if(result.filter(r=>r.type==="media").length>1||Buffer.byteLength(JSON.stringify(result))>1800)throw Error("invalid_test_cases");
    return result;
}
function validateCases(cases){
    if(!Array.isArray(cases)||cases.length<1||cases.length>6||cases.length>3&&!cases.some(c=>exact(c,["args","expectedMenu"]))||cases.length>4&&!cases.some(c=>exact(c,["args","expectedMenu"])&&exact(c.expectedMenu,["text","buttonText","rows"])))throw Error("invalid_test_cases");
    return Array.from(cases,c=>{
        const isText=exact(c,["args","expected"]),isMenu=exact(c,["args","expectedMenu"]),isMedia=exact(c,["args","expectedMedia"]),isSequence=exact(c,["args","expectedReplies"]);
        if(!(isText||isMenu||isMedia||isSequence)||!Array.isArray(c.args)||c.args.length>8)throw Error("invalid_test_cases");
        const args=Array.from(c.args,a=>{if(!str(a,100))throw Error("invalid_test_cases");return a;});
        if(isMenu){try{return {args,expectedMenu:validateMenu(c.expectedMenu)};}catch{throw Error("invalid_test_cases");}}
        if(isMedia){try{return {args,expectedMedia:validateMedia(c.expectedMedia)};}catch{throw Error("invalid_test_cases");}}
        if(isSequence){try{return {args,expectedReplies:validateReplies(c.expectedReplies)};}catch{throw Error("invalid_test_cases");}}
        if(!str(c.expected,500)||!c.expected.trim())throw Error("invalid_test_cases");
        return {args,expected:c.expected};
    });
}
function encodeTest(source,cases){
    if(!str(source,8192)||!source.trim())throw Error("invalid_source");
    const payload=JSON.stringify({suite:SUITE,source,cases:validateCases(cases)});
    if(Buffer.byteLength(payload)>16384)throw Error("invalid_test_cases");
    return {language:"command_test",source:payload,hash:hash(payload)};
}
function decodeTest(payload){
    if(!str(payload,16384))throw Error("invalid_test_cases");
    const value=JSON.parse(payload);
    if(!exact(value,["suite","source","cases"])||value.suite!==SUITE||!str(value.source,8192)||!value.source.trim())throw Error("invalid_test_cases");
    return {source:value.source,cases:validateCases(value.cases)};
}
async function testCommand(source,cases,runDraft){
    if(typeof runDraft!=="function")throw Error("runner_unavailable");
    const request=encodeTest(source,cases),raw=await runDraft(request);
    if(raw?.hash!==request.hash)throw Error("unconfirmed_result");
    const r=normalizeResult(raw);
    return {...r,suite:SUITE,sourceHash:hash(source),requestHash:request.hash,caseCount:cases.length,complete:false};
}
module.exports={encodeTest,decodeTest,validateCases,validateMenu,menuActions,validateMedia,validateReplies,testCommand};
