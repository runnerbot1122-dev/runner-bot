"use strict";
const {parseModule}=require("meriyah");
const {parseConsole}=require("./aiDeveloperConsole");
function rawCode(text){
    if(typeof text!=="string")return null;
    if(text.startsWith("~"))return parseConsole(text);
    if(!text.startsWith("$"))return null;
    const source=text.slice(1);
    if(!source.trim()||Buffer.byteLength(source)>16384||source.includes("\0")||Buffer.from(source,"utf8").toString("utf8")!==source)throw Error("invalid_source");
    return {language:"javascript_async",source};
}
function autoReturn(source){
    // Parse only; the resulting source runs in the separate worker.
    const clean=source.trim().replace(/;$/u,"");
    const candidate="return (\n"+clean+"\n);";
    try{
        const tree=parseModule("async function __console(){\n"+candidate+"\n}");
        if(tree.body.length===1&&tree.body[0].body.body.length===1&&tree.body[0].body.body[0].type==="ReturnStatement"&&Buffer.byteLength(candidate)<=16384)return candidate;
    }catch{}
    return source;
}
function groupRuntimeEnabled(env=process.env){return env.BOT_DEV_GROUP_RUNTIME!=="false";}
module.exports={rawCode,autoReturn,groupRuntimeEnabled};
