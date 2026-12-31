"use strict";
// Static recognition only. Never evaluate user code or expose a live socket.
const {parseModule}=require("meriyah");
function member(n,object,property){
    return n?.type==="MemberExpression"&&!n.computed&&!n.optional&&n.object?.type==="Identifier"&&n.object.name===object&&n.property?.type==="Identifier"&&n.property.name===property;
}
function literal(n,now,depth=0){
    if(!n||depth>6)throw Error("invalid_send_syntax");
    if(n.type==="Literal"&&["string","boolean","number"].includes(typeof n.value)&&!(typeof n.value==="number"&&!Number.isFinite(n.value)))return n.value;
    if(n.type==="ArrayExpression"&&n.elements.length<=8)return n.elements.map(x=>literal(x,now,depth+1));
    if(n.type==="ObjectExpression"&&n.properties.length<=8){
        const result={};
        for(const p of n.properties){
            if(p.type!=="Property"||p.computed||p.method||p.shorthand||p.kind!=="init")throw Error("invalid_send_syntax");
            const key=p.key.type==="Identifier"?p.key.name:p.key.type==="Literal"?p.key.value:null;
            if(typeof key!=="string"||!["text","poll","name","values","selectableCount","endDate","hideVoter","canAddOption"].includes(key)||Object.hasOwn(result,key))throw Error("invalid_send_syntax");
            result[key]=literal(p.value,now,depth+1);
        }
        return result;
    }
    // Only the exact fixed relative-date expression, interpreted as data.
    if(n.type==="NewExpression"&&n.callee?.type==="Identifier"&&n.callee.name==="Date"&&n.arguments.length===1){
        const a=n.arguments[0],l=a?.left,r=a?.right;
        if(a?.type==="BinaryExpression"&&a.operator==="+"&&l?.type==="CallExpression"&&!l.optional&&member(l.callee,"Date","now")&&l.arguments.length===0&&r?.type==="Literal"&&Number.isSafeInteger(r.value)&&r.value>0&&r.value<=7*86400000)return new Date(now()+r.value).toISOString();
    }
    throw Error("invalid_send_syntax");
}
function quoteOption(node){
    if(node?.type!=="ObjectExpression"||node.properties.length!==1)return false;
    const p=node.properties[0];
    return p.type==="Property"&&!p.computed&&!p.method&&!p.shorthand&&p.kind==="init"&&p.key.type==="Identifier"&&p.key.name==="quoted"&&p.value.type==="Identifier"&&p.value.name==="m";
}
function parseSendSyntax(source,{now=Date.now}={}){
    if(typeof source!=="string"||Buffer.byteLength(source)>4000||(!source.includes("sendMessage")&&!source.includes("sendLocationButtonCard")))return null;
    let tree;
    try{tree=parseModule(source);}catch{return null;}
    if(tree.body.length!==1)return null;
    const s=tree.body[0];
    let node;
    if(s.type==="ExpressionStatement")node=s.expression;
    else if(s.type==="VariableDeclaration"&&s.kind==="const"&&s.declarations.length===1&&s.declarations[0].id.type==="Identifier")node=s.declarations[0].init;
    else return null;
    if(node?.type==="AwaitExpression")node=node.argument;
    if(node?.type!=="CallExpression"||node.optional)return null;
    if(member(node.callee,"sock","sendLocationButtonCard")){
        if(node.arguments.length!==2||!member(node.arguments[0],"m","chat"))throw Error("invalid_send_syntax");
        const card=node.arguments[1];
        if(card?.type!=="ObjectExpression"||card.properties.length!==4)throw Error("invalid_send_syntax");
        const fields={};
        for(const p of card.properties){
            const k=p.key?.type==="Identifier"?p.key.name:p.key?.type==="Literal"?p.key.value:null;
            if(p.type!=="Property"||p.computed||p.method||p.shorthand||p.kind!=="init"||!["title","subtitle","text","thumbnail"].includes(k)||Object.hasOwn(fields,k)||p.value?.type!=="Literal"||typeof p.value.value!=="string")throw Error("invalid_send_syntax");
            fields[k]=p.value.value;
        }
        if(fields.thumbnail!=="menu-image")throw Error("invalid_send_syntax");
        return {operation:"send_location_card",arguments:fields};
    }
    if(!member(node.callee,"sock","sendMessage"))return null;
    if(![2,3].includes(node.arguments.length)||!member(node.arguments[0],"m","chat"))throw Error("invalid_send_syntax");
    const quoted=node.arguments.length===3;
    if(quoted&&!quoteOption(node.arguments[2]))throw Error("invalid_send_syntax");
    const content=literal(node.arguments[1],now);
    if(!content||Object.getPrototypeOf(content)!==Object.prototype||Object.keys(content).length!==1)throw Error("invalid_send_syntax");
    if(Object.hasOwn(content,"text"))return {operation:quoted?"send_quoted_text":"send_text",arguments:{text:content.text}};
    if(quoted)throw Error("invalid_send_syntax");
    if(Object.hasOwn(content,"poll"))return {operation:"create_advanced_poll",arguments:content.poll};
    throw Error("invalid_send_syntax");
}
module.exports={parseSendSyntax};
